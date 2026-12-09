-- 0006 · יומן (audit_log)
--
-- מי, מתי, איזו פעולה, על איזו רשומה (ARCHITECTURE §5.5).
-- שתי דרכים לכתוב, ושתיהן קובעות את המבצע לפי ה-JWT ולא לפי מה שהלקוח שלח:
--   app.write_audit(...)      נקראת מפעולת שרת, לפעולה עסקית ("אישר שכר לחודש").
--   app.audit_row_change()    טריגר על טבלאות של כסף, שכר והרשאות: רשת ביטחון גם אם
--                             פעולת השרת שכחה לרשום.
-- קריאה: בעלים בלבד. עדכון ומחיקה: אסורים לכולם, כולל תפקיד השירות.

create table app.audit_log (
  id          bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  actor_id    uuid,                       -- NULL = תפקיד השירות (צינור, סקריפט)
  actor_role  text,
  action      text not null check (btrim(action) <> ''),   -- INSERT / UPDATE / DELETE, או שם פעולה עסקית
  entity      text not null check (btrim(entity) <> ''),   -- שם הטבלה או הישות
  entity_id   text,
  summary     text,
  before_data jsonb,
  after_data  jsonb,
  meta        jsonb
);
create index audit_log_time_idx on app.audit_log (occurred_at desc);
create index audit_log_entity_idx on app.audit_log (entity, entity_id, occurred_at desc);
create index audit_log_actor_idx on app.audit_log (actor_id, occurred_at desc);
alter table app.audit_log enable row level security;

create function app.write_audit(
  p_action    text,
  p_entity    text,
  p_entity_id text default null,
  p_summary   text default null,
  p_meta      jsonb default null
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id bigint;
begin
  -- משתמש מחובר בלי תפקיד פעיל אינו כותב ליומן. תפקיד השירות (בלי JWT) רשאי.
  if (select auth.uid()) is not null and (select app.current_user_role()) is null then
    raise exception 'no active role' using errcode = '42501';
  end if;
  insert into app.audit_log (actor_id, actor_role, action, entity, entity_id, summary, meta)
  values ((select auth.uid()), (select app.current_user_role())::text,
          p_action, p_entity, p_entity_id, p_summary, p_meta)
  returning id into v_id;
  return v_id;
end;
$$;

-- טריגר שורה. הארגומנט הראשון: שם עמודת המזהה (ברירת מחדל id).
create function app.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key    text := coalesce(tg_argv[0], 'id');
  v_before jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_after  jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
begin
  if tg_op = 'UPDATE' and v_before = v_after then
    return new;
  end if;
  insert into app.audit_log (actor_id, actor_role, action, entity, entity_id, before_data, after_data)
  values ((select auth.uid()), (select app.current_user_role())::text, tg_op,
          tg_table_schema || '.' || tg_table_name,
          coalesce(v_after ->> v_key, v_before ->> v_key),
          v_before, v_after);
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

-- היומן אינו ניתן לשינוי. הטריגר חוסם גם את מי שעוקף RLS.
create function app.audit_log_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit_log is append-only' using errcode = 'P0001';
end;
$$;
create trigger audit_log_no_change before update or delete on app.audit_log
  for each row execute function app.audit_log_immutable();
create trigger audit_log_no_truncate before truncate on app.audit_log
  for each statement execute function app.audit_log_immutable();

-- הרשאות: כל שינוי בטבלת המשתמשים נרשם.
create trigger app_users_audit after insert or update or delete on app.app_users
  for each row execute function app.audit_row_change('user_id');
