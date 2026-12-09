-- 0021 · השלמות למסך ההגדרות והמשתמשים
--
-- שני דברים כאן חושפים מידע שלא היה נגיש עד עכשיו, ושניהם לבעלים בלבד:
--   app.list_auth_accounts()   מי נרשם ב-Auth (כולל מי שעוד אין לו גישה).
--   mart.ingest_runs_recent    הריצות האחרונות של הצינור, כולל הודעת השגיאה.
-- שניהם קוראים טבלאות שלמשתמש עצמו אין אליהן גישה (auth.users, raw.ingest_runs),
-- ולכן רצים בהרשאות הבעלים של האובייקט ובודקים בפנים מי הקורא.

-- ═════════════════════════ עובדים ═════════════════════════

-- תיקון: הגרסה מ-0016 דרסה את hired_on ואת left_on בכל שמירה, כך ששמירה מהמסך
-- (ששולח NULL) מחקה את שני התאריכים. עכשיו פרמטר ריק משאיר את הערך הקיים.
-- החתימה לא השתנתה. המחיר: אי אפשר לרוקן תאריך קיים דרך הפונקציה.
create or replace function app.save_employee(
  p_employee_id integer,
  p_full_name   text,
  p_job_role    text,
  p_store_id    integer,
  p_is_active   boolean default true,
  p_hired_on    date default null,
  p_left_on     date default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id     integer;
  v_before jsonb;
  v_after  jsonb;
begin
  if not (select app.is_owner()) then
    raise exception 'only the owner may change employees' using errcode = '42501';
  end if;

  if p_employee_id is null then
    insert into core.employees as e (full_name, job_role, store_id, is_active, origin, hired_on, left_on)
    values (p_full_name, p_job_role, p_store_id, p_is_active, 'manual', p_hired_on, p_left_on)
    returning e.id, to_jsonb(e) into v_id, v_after;
  else
    select to_jsonb(e) into v_before from core.employees e where e.id = p_employee_id for update;
    if v_before is null then
      raise exception 'employee % not found', p_employee_id;
    end if;
    update core.employees e
    set full_name = case when e.origin = 'manual' then p_full_name else e.full_name end,
        job_role  = p_job_role,
        store_id  = p_store_id,
        is_active = p_is_active,
        hired_on  = coalesce(p_hired_on, e.hired_on),
        left_on   = coalesce(p_left_on, e.left_on)
    where e.id = p_employee_id
    returning e.id, to_jsonb(e) into v_id, v_after;
  end if;

  insert into app.audit_log (actor_id, actor_role, action, entity, entity_id, before_data, after_data)
  values ((select auth.uid()), 'owner', case when p_employee_id is null then 'INSERT' else 'UPDATE' end,
          'core.employees', v_id::text, v_before, v_after);
  return v_id;
end;
$$;

-- שלוש עמודות נוספות בסוף ה-view. תאריכי תחילת וסיום העבודה הם נתוני עובד:
-- הם מוחזרים לבעלים ולעובד עצמו, ואצל מנהל הסניף יוצאים NULL. origin אינו רגיש.
create or replace view mart.employees with (security_invoker = true) as
select e.id, e.full_name, e.job_role, e.store_id, e.is_active, e.comax_agent_code,
       case when (select app.is_owner()) or e.id = (select app.current_employee_id()) then e.hired_on end as hired_on,
       case when (select app.is_owner()) or e.id = (select app.current_employee_id()) then e.left_on end  as left_on,
       e.origin
from core.employees e;

-- ═════════════════════════ חשבונות ב-Auth ═════════════════════════
-- הדרך של הבעלים לראות מי נרשם וממתין לאישור, בלי מפתח השירות.
-- מוחזרים שישה שדות בלבד. שום דבר אחר מ-auth.users (סיסמה מגובבת, טלפון,
-- metadata, אסימונים) אינו נקרא ואינו מוחזר, וגם לא סוד גורם האימות.
-- מי שאינו בעלים עם session מהימן (aal2) מקבל שגיאת הרשאה, לא רשימה ריקה.
create function app.list_auth_accounts()
returns table (
  user_id          uuid,
  email            text,
  created_at       timestamptz,
  last_sign_in_at  timestamptz,
  has_verified_mfa boolean,
  has_app_user     boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- app.is_owner() כולל את בדיקת ה-aal2 (app.session_is_trusted) ואת is_active.
  if not (select app.is_owner()) then
    raise exception 'only the owner may list accounts' using errcode = '42501';
  end if;

  return query
  select u.id,
         u.email::text,
         u.created_at,
         u.last_sign_in_at,
         exists (select 1 from auth.mfa_factors f
                 where f.user_id = u.id and f.status::text = 'verified'),
         exists (select 1 from app.app_users a where a.user_id = u.id)
  from auth.users u
  order by u.created_at desc nulls last, u.id;
end;
$$;

comment on function app.list_auth_accounts() is
  'בעלים בלבד. כל חשבון ב-auth.users: מזהה, אימייל, הרשמה, כניסה אחרונה, האם יש גורם דו-שלבי מאומת, האם יש לו שורה ב-app_users.';

-- ═════════════════════════ ריצות הצינור ═════════════════════════
-- 14 הריצות האחרונות. raw אינו נגיש למשתמשים, ולכן ה-view רץ בכוונה בהרשאות
-- הבעלים שלו (כמו app.user_directory) ומסנן בעצמו: מי שאינו בעלים מקבל 0 שורות.
-- העמודה steps (פירוט השלבים) אינה נחשפת. security_barrier: תנאי שהקורא מוסיף
-- לשאילתה לא מורץ על שורות לפני שהסינון של ה-view עצמו רץ.
create view mart.ingest_runs_recent with (security_barrier = true) as
select r.id, r.trigger_source, r.status, r.started_at, r.finished_at,
       round(extract(epoch from r.finished_at - r.started_at))::integer as duration_seconds,
       r.business_date_from, r.business_date_to,
       r.failed_step, r.error_message,
       r.files_expected, r.files_pulled, r.rows_raw, r.rows_core, r.rows_failed
from raw.ingest_runs r
where (select app.is_owner())
order by r.started_at desc, r.id desc
limit 14;

comment on view mart.ingest_runs_recent is '14 הריצות האחרונות של הצינור, לבעלים בלבד. security definer בכוונה.';

-- ═════════════════════════ הרשאות ═════════════════════════
revoke execute on function app.list_auth_accounts() from public, anon;
grant execute on function app.list_auth_accounts() to authenticated, service_role;
grant select on mart.ingest_runs_recent to authenticated, service_role;

select app.assert_locked_down();
