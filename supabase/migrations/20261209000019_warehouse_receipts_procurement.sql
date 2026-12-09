-- 0019 · השלמות למחסנים, לקליטות ולרכש
--
-- מה שהמודולים שנבנו מעל הסכמה דיווחו שחסר להם. אין כאן טבלאות חדשות.
-- כל פונקציה כאן רצה בהרשאות הקורא (לא security definer): RLS של הטבלאות חל
-- עליה, ובדיקת התפקיד בפנים נועדה רק להחזיר שגיאה ברורה במקום "0 שורות".

-- ═════════════════════════ מחסנים ═════════════════════════

-- סימון "בוצע" לשורה בדוח העברות שמור.
alter table app.transfer_report_lines
  add column done_at timestamptz,
  add column done_by uuid,
  -- שורה שלא בוצעה אינה מחזיקה "מי ביצע". ההפך מותר: העברת היסטוריה בלי משתמש.
  add constraint transfer_report_lines_done_by_needs_done_at check (done_by is null or done_at is not null);

comment on column app.transfer_report_lines.done_at is 'מתי השורה סומנה כבוצעה. NULL = עוד לא בוצעה. השעה נקבעת במסד.';
comment on column app.transfer_report_lines.done_by is 'מי סימן. נקבע לפי ה-JWT; ערך שהלקוח שלח נדרס.';

-- מי סימן ומתי נקבעים כאן, ולא לפי מה שהלקוח שלח. ביטול הסימון מנקה את שניהם.
-- כשאין משתמש (תפקיד השירות, סקריפט העברה) הערכים שנשלחו נשמרים כמו שהם.
create function app.transfer_report_lines_done()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if new.done_at is null then
    new.done_by := null;
  elsif tg_op = 'INSERT' or old.done_at is null then
    if v_uid is not null then
      new.done_at := now();
      new.done_by := v_uid;
    end if;
  elsif v_uid is not null then
    -- כבר מסומנת: הסימון המקורי נשאר.
    new.done_at := old.done_at;
    new.done_by := old.done_by;
  end if;
  return new;
end;
$$;
create trigger transfer_report_lines_done before insert or update on app.transfer_report_lines
  for each row execute function app.transfer_report_lines_done();

-- שמירת דוח העברות: הדוח וכל שורותיו יחד, או כלום.
-- p_lines: מערך של {product_id, from_store_id, to_store_id, suggested_qty, qty}.
-- qty ריק = כמו suggested_qty.
create function app.save_transfer_report(
  p_title         text,
  p_department_id integer,
  p_stock_date    date,
  p_lines         jsonb
)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_id bigint;
begin
  if not (select app.has_role('owner', 'buyer')) then
    raise exception 'only the owner or a buyer may save a transfer report' using errcode = '42501';
  end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'p_lines must be a non-empty JSON array' using errcode = '22023';
  end if;

  insert into app.transfer_reports (title, department_id, stock_date)
  values (p_title, p_department_id, p_stock_date)
  returning id into v_id;

  insert into app.transfer_report_lines (report_id, product_id, from_store_id, to_store_id, suggested_qty, qty)
  select v_id, r.product_id, r.from_store_id, r.to_store_id, r.suggested_qty, coalesce(r.qty, r.suggested_qty)
  from jsonb_to_recordset(p_lines) as r(
         product_id integer, from_store_id integer, to_store_id integer, suggested_qty integer, qty integer);

  return v_id;
end;
$$;

-- ═════════════════════════ קליטות ═════════════════════════

-- אחוז ההנחה כעמודה, ולא כטקסט בתוך ההערה.
alter table app.receipt_decisions
  add column discount_pct numeric(5,2),
  add constraint receipt_decisions_discount_pct check (
    discount_pct is null or (action = 'discount' and discount_pct between 0 and 100)
  );

comment on column app.receipt_decisions.discount_pct is 'אחוז ההנחה שהוחלט עליו, 0 עד 100. NULL כשהפעולה אינה הנחה.';

-- לכל שורת קליטה לכל היותר החלטה פתוחה אחת. "פתוחה" כמו ב-0012
-- (receipt_decisions_open_idx): execution = 'pending'. החלטה שבוצעה או בוטלה אינה
-- חוסמת החלטה חדשה. שתי בקשות בו-זמנית על אותה שורה: השנייה נכשלת ב-23505.
create unique index receipt_decisions_one_open_uq
  on app.receipt_decisions (receipt_line_id)
  where execution = 'pending';

-- ה-view מקבל ארבע עמודות נוספות בסופו, מההחלטה האחרונה שלא בוטלה. העמודות
-- הקיימות, סדרן והרשאותיו לא משתנים, ולכן מי שקורא אותו היום לא נשבר.
create or replace view app.receipt_alerts with (security_invoker = true) as
with cfg as (
  select app.setting_number('receipts.return_window_days')::integer as window_days,
         app.setting_number('receipts.alert_days_before')::integer  as alert_days,
         app.setting_number('receipts.min_unit_cost')               as min_unit_cost
)
select s.receipt_line_id, s.receipt_id, s.doc_number,
       s.supplier_id, su.name as supplier_name,
       s.store_id, st.name as store_name,
       s.product_id, p.name as product_name, p.item_code,
       s.received_on, s.unit_cost, s.qty_received, s.qty_sold, s.qty_remaining, s.remaining_value,
       s.last_sale_date, s.as_of_date,
       (o.receipt_id is not null)                                              as deadline_overridden,
       coalesce(o.return_deadline, s.received_on + cfg.window_days)            as return_deadline,
       coalesce(o.return_deadline, s.received_on + cfg.window_days) - cfg.alert_days as alert_from,
       coalesce(o.return_deadline, s.received_on + cfg.window_days) - app.today()    as days_left,
       (s.unit_cost > cfg.min_unit_cost)                                       as above_cost_threshold,
       d.id         as decision_id,
       d.action     as decision_action,
       d.execution  as decision_execution,
       d.created_by as decision_by,
       d.created_at as decision_at,
       d.target_store_id as decision_target_store_id,
       d.note            as decision_note,
       d.qty             as decision_qty,
       d.discount_pct    as decision_discount_pct
from mart.receipt_line_status s
cross join cfg
join core.products p on p.id = s.product_id
join core.suppliers su on su.id = s.supplier_id
join core.stores st on st.id = s.store_id
left join app.receipt_overrides o on o.receipt_id = s.receipt_id
left join lateral (
  select x.id, x.action, x.execution, x.created_by, x.created_at,
         x.target_store_id, x.note, x.qty, x.discount_pct
  from app.receipt_decisions x
  where x.receipt_line_id = s.receipt_line_id and x.execution <> 'canceled'
  order by x.created_at desc, x.id desc
  limit 1
) d on true;

-- אחוז המכירה שמתחתיו מתריעים. 100 = מתריעים על כל שורה שנשארה ממנה יחידה.
-- ההחלטה העסקית עוד פתוחה (ARCHITECTURE §14, סעיף 4); 100 הוא הערך הזהיר.
insert into app.settings (key, value_type, value_number, label, unit, min_value, max_value, read_roles) values
  ('receipts.min_sold_pct', 'number', 100, 'אחוז מכירה שמתחתיו מתריעים. 100 = כל שורה שנשארה ממנה יחידה', '%', 0, 100, '{owner,buyer}');

-- שמירת ארבע הגדרות הקליטות יחד. app.settings נכתב על ידי בעלים בלבד (RLS), וכך גם כאן.
-- הכלל שבין שתי הגדרות (ההתראה חייבת להיות קצרה מהחלון) נאכף כאן, כי אילוץ על
-- שורה בודדת לא יכול לבדוק אותו. הגבולות של כל ערך נאכפים באילוץ של הטבלה.
create function app.save_receipt_settings(
  p_return_window_days integer,
  p_alert_days_before  integer,
  p_min_unit_cost      numeric,
  p_min_sold_pct       numeric
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_updated integer;
begin
  if not (select app.is_owner()) then
    raise exception 'only the owner may change settings' using errcode = '42501';
  end if;
  if p_return_window_days is null or p_alert_days_before is null
     or p_min_unit_cost is null or p_min_sold_pct is null then
    raise exception 'all four receipt settings are required' using errcode = '22023';
  end if;
  if p_alert_days_before >= p_return_window_days then
    raise exception 'alert_days_before must be smaller than return_window_days' using errcode = '22023';
  end if;

  update app.settings s
  set value_number = v.value
  from (values ('receipts.return_window_days', p_return_window_days::numeric),
               ('receipts.alert_days_before',  p_alert_days_before::numeric),
               ('receipts.min_unit_cost',      p_min_unit_cost),
               ('receipts.min_sold_pct',       p_min_sold_pct)) as v(key, value)
  where s.key = v.key;
  get diagnostics v_updated = row_count;
  if v_updated <> 4 then
    raise exception 'expected 4 receipt settings, found %', v_updated using errcode = 'P0002';
  end if;
end;
$$;

-- ═════════════════════════ רכש ═════════════════════════

-- חלון התצפית לקצב המכירה. mart.product_stats מחשב רק 30, 60 ו-90 יום, ולכן רק
-- שלושת הערכים האלה מותרים; min ו-max לבדם היו מקבלים גם 45.
alter table app.settings
  add constraint settings_velocity_window_values check (
    key <> 'procurement.velocity_window_days' or value_number in (30, 60, 90)
  );
insert into app.settings (key, value_type, value_number, label, unit, min_value, max_value, read_roles) values
  ('procurement.velocity_window_days', 'number', 30, 'חלון התצפית לקצב המכירה', 'ימים אחרונים', 30, 90, '{owner,buyer}');

-- is_pseudo נוסף בסוף ה-view. mart.product_stats כבר מסנן פריטים חשבונאיים, כך
-- שהערך כאן תמיד false; העמודה קיימת כדי שהקוד יוכל לסנן במפורש ולא להניח.
create or replace view mart.product_overview with (security_invoker = true) as
select t.*, p.name as product_name, p.item_code, p.department_id, d.name as department_name,
       p.is_active as product_is_active, s.name as last_supplier_name,
       p.is_pseudo
from mart.product_stats t
join core.products p on p.id = t.product_id
left join core.departments d on d.comax_id = p.department_id
left join core.suppliers s on s.id = t.last_supplier_id;

-- ═════════════════════════ הרשאות ═════════════════════════
revoke execute on function
  app.transfer_report_lines_done(),
  app.save_transfer_report(text, integer, date, jsonb),
  app.save_receipt_settings(integer, integer, numeric, numeric)
from public, anon;
grant execute on function
  app.transfer_report_lines_done(),
  app.save_transfer_report(text, integer, date, jsonb),
  app.save_receipt_settings(integer, integer, numeric, numeric)
to service_role;
grant execute on function
  app.save_transfer_report(text, integer, date, jsonb),
  app.save_receipt_settings(integer, integer, numeric, numeric)
to authenticated;

select app.assert_locked_down();
