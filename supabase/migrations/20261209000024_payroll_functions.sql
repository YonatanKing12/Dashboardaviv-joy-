-- 0024 · שכר: שלוש פעולות שכותבות לכמה טבלאות, כל אחת בטרנזקציה אחת
--
-- עד עכשיו כל אחת מהן הייתה רצף של קריאות נפרדות מהשרת, ומה שנכשל באמצע נשאר
-- כתוב. זה כסף של אנשים: כאן כל פעולה מתבצעת כולה או לא מתבצעת בכלל. כל שגיאה
-- בתוך הפונקציה (אילוץ, הרשאה, שורה לא תקינה) מבטלת את כל מה שנכתב בה.
--
-- שלושתן רצות בהרשאות הקורא (לא security definer): RLS של טבלאות השכר חל, והוא
-- מרשה כתיבה לבעלים בלבד. בדיקת התפקיד בפנים מחזירה שגיאה ברורה.
-- שלושתן רושמות ביומן בעצמן, בתוך אותה טרנזקציה, ובלי סכומי שכר בתקציר.
-- המסד אינו מחשב שכר: סגירת תקופה מקבלת את התוצאות שהקוד חישב ושומרת אותן.

-- ═════════════════════════ פתיחת תקופה ═════════════════════════
-- פותחת תקופה חדשה כטיוטה. מספר הימים בחודש נגזר מהלוח, ולא מועתק.
-- עם p_copy_from_previous מועתקים מהתקופה האחרונה שלפני החודש הזה: ספי היחס,
-- התעריפים והתקרות, הכללים והמדרגות. מדדים, התאמות ותוצאות אינם מועתקים.
-- חודש שכבר יש לו תקופה: 23505. העתקה כשאין תקופה קודמת: P0002.
create function app.open_payroll_period(
  p_month              date,
  p_copy_from_previous boolean default false
)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_month    date := date_trunc('month', p_month)::date;
  v_prev_id  integer;
  v_yellow   numeric;
  v_red      numeric;
  v_id       integer;
  v_rule_id  bigint;
  v_rules    integer := 0;
  v_rule     record;
begin
  if not (select app.is_owner()) then
    raise exception 'only the owner may open a payroll period' using errcode = '42501';
  end if;
  if p_month is null then
    raise exception 'p_month is required' using errcode = '22023';
  end if;
  if exists (select 1 from app.payroll_periods p where p.month = v_month) then
    raise exception 'a payroll period for % already exists', to_char(v_month, 'YYYY-MM') using errcode = '23505';
  end if;

  if coalesce(p_copy_from_previous, false) then
    select p.id, p.ratio_yellow, p.ratio_red into v_prev_id, v_yellow, v_red
    from app.payroll_periods p
    where p.month < v_month
    order by p.month desc
    limit 1;
    if v_prev_id is null then
      raise exception 'no previous payroll period to copy from' using errcode = 'P0002';
    end if;
  end if;

  insert into app.payroll_periods (month, days_in_month, days_elapsed, ratio_yellow, ratio_red, status)
  values (v_month, extract(day from v_month + interval '1 month - 1 day')::smallint, 0, v_yellow, v_red, 'draft')
  returning id into v_id;

  if v_prev_id is not null then
    insert into app.payroll_period_rates (period_id, pay_scope, hourly_rate, base_amount, cap_amount)
    select v_id, r.pay_scope, r.hourly_rate, r.base_amount, r.cap_amount
    from app.payroll_period_rates r
    where r.period_id = v_prev_id;

    for v_rule in
      select r.id, r.pay_scope, r.store_id, r.category_key, r.min_profit_pct, r.sort_order
      from app.bonus_rules r
      where r.period_id = v_prev_id
      order by r.id
    loop
      insert into app.bonus_rules (period_id, pay_scope, store_id, category_key, min_profit_pct, sort_order)
      values (v_id, v_rule.pay_scope, v_rule.store_id, v_rule.category_key, v_rule.min_profit_pct, v_rule.sort_order)
      returning id into v_rule_id;

      insert into app.bonus_rule_tiers (rule_id, threshold, payout)
      select v_rule_id, t.threshold, t.payout
      from app.bonus_rule_tiers t
      where t.rule_id = v_rule.id;

      v_rules := v_rules + 1;
    end loop;
  end if;

  perform app.write_audit(
    'payroll_period.create', 'app.payroll_periods', v_id::text,
    case when v_prev_id is null
         then 'נפתחה תקופת שכר ריקה ל-' || to_char(v_month, 'MM/YYYY')
         else 'נפתחה תקופת שכר ל-' || to_char(v_month, 'MM/YYYY') || ', עם העתקת כללים מהתקופה הקודמת' end,
    jsonb_build_object('copied_from_period_id', v_prev_id, 'copied_rules', v_rules));
  return v_id;
end;
$$;

-- ═════════════════════════ שמירת כלל עם המדרגות שלו ═════════════════════════
-- כלל אחד לכל (תקופה, סוג שכר, סניף, קטגוריה): אם קיים הוא מתעדכן, אחרת נוצר.
-- המדרגות מוחלפות לרשימה שנשלחה: מה שלא ברשימה נמחק, והשאר נכתב. אין רגע שבו
-- הכלל נשאר בלי מדרגות (ומשלם אפס) או עם ערבוב של ישנות וחדשות.
-- p_tiers: מערך של {threshold, payout}, לפחות מדרגה אחת. סף חיובי, סף ייחודי
-- ותשלום לא שלילי נאכפים באילוצי הטבלה. תקרת האחוז בקטגוריית אחוז נשארת בקוד.
-- p_sort_order ריק: בכלל קיים הסדר נשאר, בכלל חדש 100.
-- תקופה סגורה אינה ניתנת לשינוי.
create function app.save_bonus_rule(
  p_period_id      integer,
  p_pay_scope      text,
  p_store_id       integer,
  p_category_key   text,
  p_min_profit_pct numeric,
  p_tiers          jsonb,
  p_sort_order     integer default null
)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_status  text;
  v_rule_id bigint;
  v_tiers   integer;
begin
  if not (select app.is_owner()) then
    raise exception 'only the owner may change bonus rules' using errcode = '42501';
  end if;
  if jsonb_typeof(p_tiers) is distinct from 'array' or jsonb_array_length(p_tiers) = 0 then
    raise exception 'a bonus rule needs at least one tier' using errcode = '22023';
  end if;

  -- נעילת התקופה: סגירה שרצה במקביל תחכה, ולא תקפיא תוצאות על חצי כלל.
  select p.status into v_status from app.payroll_periods p where p.id = p_period_id for share;
  if v_status is null then
    raise exception 'payroll period % not found', p_period_id using errcode = 'P0002';
  end if;
  if v_status = 'closed' then
    raise exception 'payroll period % is closed and cannot be changed', p_period_id using errcode = 'P0001';
  end if;

  insert into app.bonus_rules as r (period_id, pay_scope, store_id, category_key, min_profit_pct, sort_order)
  values (p_period_id, p_pay_scope, p_store_id, p_category_key, coalesce(p_min_profit_pct, 0), coalesce(p_sort_order, 100))
  on conflict on constraint bonus_rules_one_per_scope do update
    set min_profit_pct = excluded.min_profit_pct,
        sort_order     = coalesce(p_sort_order, r.sort_order)
  returning r.id into v_rule_id;

  delete from app.bonus_rule_tiers t
  where t.rule_id = v_rule_id
    and t.threshold not in (
      select x.threshold from jsonb_to_recordset(p_tiers) as x(threshold numeric, payout numeric)
      where x.threshold is not null);

  -- שני ספים זהים ברשימה אחת נכשלים כאן (21000), ולא נבחר אחד מהם בשקט.
  insert into app.bonus_rule_tiers as t (rule_id, threshold, payout)
  select v_rule_id, x.threshold, x.payout
  from jsonb_to_recordset(p_tiers) as x(threshold numeric, payout numeric)
  on conflict (rule_id, threshold) do update set payout = excluded.payout;
  get diagnostics v_tiers = row_count;

  perform app.write_audit(
    'bonus_rule.save', 'app.bonus_rules', v_rule_id::text,
    'עודכן כלל בונוס (' || p_category_key || ', ' || p_pay_scope || ')',
    jsonb_build_object('period_id', p_period_id, 'store_id', p_store_id, 'tiers', v_tiers));
  return v_rule_id;
end;
$$;

-- ═════════════════════════ סגירת תקופה ═════════════════════════
-- שומרת את תוצאת החישוב של כל עובד כשורה קפואה ומסמנת את התקופה כסגורה, יחד.
-- אם שורה אחת נדחית (עובד שאינו קיים, סכום שלילי, עובד שמופיע פעמיים), שום שורה
-- לא נשמרת והתקופה נשארת פעילה.
-- p_results: מערך של {employee_id, pay_scope, base_amount, bonus_amount,
--   direct_bonus, additions_amount, fines_amount, gross_amount, was_capped, breakdown}.
-- רק התקופה הפעילה נסגרת, ורק כשהנתונים מגיעים עד סוף החודש.
-- מחזירה את מספר הגרסה שנכתבה (1 בסגירה ראשונה).
create function app.close_payroll_period(
  p_period_id integer,
  p_results   jsonb
)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_period  record;
  v_version integer;
  v_total   integer;
  v_written integer;
begin
  if not (select app.is_owner()) then
    raise exception 'only the owner may close a payroll period' using errcode = '42501';
  end if;
  if jsonb_typeof(p_results) is distinct from 'array' or jsonb_array_length(p_results) = 0 then
    raise exception 'refusing to close a payroll period without results' using errcode = '22023';
  end if;
  v_total := jsonb_array_length(p_results);

  -- נעילה: שתי סגירות במקביל, או שמירת כלל במקביל, לא יתערבבו.
  select p.id, p.status, p.days_elapsed, p.days_in_month into v_period
  from app.payroll_periods p
  where p.id = p_period_id
  for update;
  if v_period.id is null then
    raise exception 'payroll period % not found', p_period_id using errcode = 'P0002';
  end if;
  if v_period.status <> 'active' then
    raise exception 'only the active payroll period can be closed' using errcode = 'P0001';
  end if;
  if v_period.days_elapsed < v_period.days_in_month then
    raise exception 'the period data does not reach the end of the month yet' using errcode = 'P0001';
  end if;

  select coalesce(max(r.version), 0) + 1 into v_version
  from app.payroll_results r
  where r.period_id = p_period_id;

  insert into app.payroll_results
    (period_id, employee_id, version, pay_scope, base_amount, bonus_amount, direct_bonus,
     additions_amount, fines_amount, gross_amount, was_capped, breakdown)
  select p_period_id, x.employee_id, v_version, x.pay_scope, x.base_amount, x.bonus_amount,
         coalesce(x.direct_bonus, 0), coalesce(x.additions_amount, 0), coalesce(x.fines_amount, 0),
         x.gross_amount, coalesce(x.was_capped, false), x.breakdown
  from jsonb_to_recordset(p_results) as x(
         employee_id integer, pay_scope text, base_amount numeric, bonus_amount numeric,
         direct_bonus numeric, additions_amount numeric, fines_amount numeric,
         gross_amount numeric, was_capped boolean, breakdown jsonb);
  get diagnostics v_written = row_count;
  if v_written <> v_total then
    raise exception 'expected % payroll results, wrote %', v_total, v_written using errcode = 'P0001';
  end if;

  update app.payroll_periods p
  set status = 'closed', closed_at = now(), closed_by = (select auth.uid())
  where p.id = p_period_id;

  perform app.write_audit(
    'payroll_period.close', 'app.payroll_periods', p_period_id::text,
    'תקופת שכר נסגרה והתוצאות הוקפאו',
    jsonb_build_object('employees', v_written, 'version', v_version));
  return v_version;
end;
$$;

-- ═════════════════════════ הרשאות ═════════════════════════
revoke execute on function
  app.open_payroll_period(date, boolean),
  app.save_bonus_rule(integer, text, integer, text, numeric, jsonb, integer),
  app.close_payroll_period(integer, jsonb)
from public, anon;
grant execute on function
  app.open_payroll_period(date, boolean),
  app.save_bonus_rule(integer, text, integer, text, numeric, jsonb, integer),
  app.close_payroll_period(integer, jsonb)
to authenticated, service_role;

select app.assert_locked_down();
