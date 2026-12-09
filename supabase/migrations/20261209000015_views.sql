-- 0015 · views
--
-- כל ה-views כאן מוגדרים security_invoker: הם רצים בהרשאות הקורא, ו-RLS של
-- הטבלאות שמתחת חל עליהם. החריג היחיד הוא app.user_directory, ומוסבר במקומו.

-- ───────────────────────── mart: ישויות האב לקריאה ─────────────────────────
-- core אינו נחשף ל-API. המסכים מקבלים שמות של מחסנים, מוצרים, ספקים ועובדים דרך
-- ה-views האלה. עובדות (שורות מכירה, מלאי יומי) אינן נחשפות בכלל: המסכים קוראים סיכומים.
create view mart.stores with (security_invoker = true) as
select s.id, s.comax_code, s.name, s.short_name, s.kind, s.counts_in_inventory,
       s.is_sales_point, s.parent_store_id, s.is_active, s.display_order
from core.stores s;

create view mart.departments with (security_invoker = true) as
select d.comax_id as id, d.name
from core.departments d;

create view mart.products with (security_invoker = true) as
select p.id, p.comax_item_id, p.item_code, p.name, p.department_id, d.name as department_name,
       p.group_id, p.is_pseudo, p.is_active
from core.products p
left join core.departments d on d.comax_id = p.department_id;

create view mart.suppliers with (security_invoker = true) as
select s.id, s.comax_code, s.name, s.is_placeholder, s.is_active
from core.suppliers s;

create view mart.employees with (security_invoker = true) as
select e.id, e.full_name, e.job_role, e.store_id, e.is_active, e.comax_agent_code
from core.employees e;

-- נתוני פריט יחד עם שם הפריט, המחלקה והספק האחרון: שאילתה אחת למסך הרכש.
create view mart.product_overview with (security_invoker = true) as
select t.*, p.name as product_name, p.item_code, p.department_id, d.name as department_name,
       p.is_active as product_is_active, s.name as last_supplier_name
from mart.product_stats t
join core.products p on p.id = t.product_id
left join core.departments d on d.comax_id = p.department_id
left join core.suppliers s on s.id = t.last_supplier_id;

-- אותו דבר לפי פריט ומחסן: שאילתה אחת למנתח המחסנים.
create view mart.product_store_overview with (security_invoker = true) as
select t.*, p.name as product_name, p.item_code, p.department_id
from mart.product_store_stats t
join core.products p on p.id = t.product_id;

-- ───────────────────────── app: שמות משתמשים ─────────────────────────
-- "מי קיבל את ההחלטה" דורש שם לכל משתמש, אבל app_users עצמה נראית רק לבעלים
-- ולמשתמש עצמו. ה-view הזה רץ בכוונה בהרשאות הבעלים שלו (עוקף RLS) וחושף שלוש
-- עמודות לא רגישות בלבד, ורק למי שיש לו תפקיד פעיל.
create view app.user_directory as
select u.user_id, u.display_name, u.role
from app.app_users u
where (select app.current_user_role()) is not null;

comment on view app.user_directory is 'שם ותפקיד בלבד, לכל משתמש פעיל במערכת. security definer בכוונה.';

-- ───────────────────────── כספים ─────────────────────────
-- שיק שעבר תאריכו נחשב ששולם, גם אם הסטטוס עדיין "ממתין".
create view app.checks_effective with (security_invoker = true) as
select c.*,
       (c.status = 'cleared' or (c.status = 'pending' and c.due_date < app.today())) as is_paid,
       (c.status = 'pending' and c.due_date >= app.today())                          as is_open
from app.checks c;

-- כל התנועות בכרטסת ספק, ממקורותיהן, בצורה אחידה. חובה מגדילה את החוב לספק.
-- ה-view אינו מחליט מה נכנס ליתרה (למשל תעודות משלוח): זה תפקידה של הפונקציה
-- היחידה בקוד (modules/finance/domain/supplier-balance.ts).
create view app.supplier_ledger with (security_invoker = true) as
select i.supplier_id, i.issue_date as entry_date, 'invoice'::text as source, i.id::text as source_id,
       i.document_type as entry_type, i.invoice_number as ref,
       case when i.side = 'debit' then i.amount else 0 end as debit,
       case when i.side = 'credit' then i.amount else 0 end as credit,
       null::boolean as is_settled, i.notes as description
from app.supplier_invoices i
where i.status = 'approved'
union all
select c.supplier_id, c.due_date, 'check', c.id::text,
       c.status, c.check_number,
       0, c.amount,
       (c.status = 'cleared' or c.due_date < app.today()), c.notes
from app.checks c
where c.direction = 'outgoing' and c.status in ('pending', 'cleared') and c.supplier_id is not null
union all
select e.supplier_id, e.entry_date, 'manual', e.id::text,
       e.entry_type, e.document_ref,
       e.debit, e.credit,
       null, e.description
from app.supplier_ledger_entries e
union all
select m.supplier_id, (m.month + interval '1 month - 1 day')::date, 'comax_purchases', to_char(m.month, 'YYYY-MM'),
       'purchases', to_char(m.month, 'YYYY-MM'),
       greatest(m.receipts_total - m.returns_total, 0), greatest(m.returns_total - m.receipts_total, 0),
       null, null
from mart.supplier_purchases_monthly m;

-- מרכיבי היתרה לכל ספק ושנה. הנוסחה שמחברת אותם נמצאת בקוד.
create view app.supplier_balance_components with (security_invoker = true) as
select l.supplier_id,
       extract(year from l.entry_date)::integer as year,
       coalesce(sum(l.debit)  filter (where l.source = 'invoice' and l.entry_type <> 'delivery_note'), 0) as invoices_debit,
       coalesce(sum(l.credit) filter (where l.source = 'invoice' and l.entry_type <> 'delivery_note'), 0) as invoices_credit,
       coalesce(sum(l.debit - l.credit) filter (where l.source = 'invoice' and l.entry_type = 'delivery_note'), 0) as delivery_notes_net,
       coalesce(sum(l.credit) filter (where l.source = 'check' and l.is_settled), 0)     as checks_paid,
       coalesce(sum(l.credit) filter (where l.source = 'check' and not l.is_settled), 0) as checks_open,
       coalesce(sum(l.debit)  filter (where l.source = 'manual'), 0) as manual_debit,
       coalesce(sum(l.credit) filter (where l.source = 'manual'), 0) as manual_credit,
       coalesce(sum(l.debit - l.credit) filter (where l.source = 'comax_purchases'), 0) as comax_purchases_net
from app.supplier_ledger l
group by l.supplier_id, extract(year from l.entry_date);

-- ───────────────────────── קליטות ─────────────────────────
-- מצב כל שורת קליטה (מ-mart) יחד עם מה שתלוי בקלט משתמש: ההגדרות, שינוי תאריך
-- בתעודה, וההחלטה האחרונה. מחושב בזמן הקריאה, ולכן שינוי הגדרה או החלטה נראה מיד.
-- אם הגדרה חסרה, העמודות הנגזרות ממנה יוצאות NULL; אין ערך ברירת מחדל שקט.
-- הקביעה אם שורה דורשת החלטה היא בקוד (modules/receipts/domain/receipt-status.ts).
create view app.receipt_alerts with (security_invoker = true) as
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
       d.created_at as decision_at
from mart.receipt_line_status s
cross join cfg
join core.products p on p.id = s.product_id
join core.suppliers su on su.id = s.supplier_id
join core.stores st on st.id = s.store_id
left join app.receipt_overrides o on o.receipt_id = s.receipt_id
left join lateral (
  select x.id, x.action, x.execution, x.created_by, x.created_at
  from app.receipt_decisions x
  where x.receipt_line_id = s.receipt_line_id and x.execution <> 'canceled'
  order by x.created_at desc, x.id desc
  limit 1
) d on true;

-- ───────────────────────── סלקום ─────────────────────────
create view app.cellcom_sales_daily with (security_invoker = true) as
select s.sale_date, s.store_id, s.employee_id,
       count(*)::integer as units,
       sum(s.amount)     as amount
from app.cellcom_sales s
where s.status = 'active'
group by s.sale_date, s.store_id, s.employee_id;

-- הרווח של סלקום הוא העמלה. טבלת התעריפים נראית לבעלים בלבד, ולכן אצל כל אחד
-- אחר העמודה commission יוצאת NULL.
create view app.cellcom_monthly with (security_invoker = true) as
select date_trunc('month', s.sale_date)::date as month, s.store_id,
       count(*)::integer as units,
       sum(s.amount)     as amount,
       sum((select r.amount_per_unit
            from app.cellcom_commission_rates r
            where r.valid_from <= s.sale_date
            order by r.valid_from desc
            limit 1)) as commission
from app.cellcom_sales s
where s.status = 'active'
group by 1, s.store_id;
