-- 0037 · קליטות: על מה נשען "נמכר" בכל שורת קליטה (תוספת בלבד, בלי מחיקות)
--
-- הבעיה. mart.refresh_receipt_status משייך מכירות לתעודות לפי FIFO, ומתחיל ממלאי
-- הפתיחה: כמה יחידות של הפריט היו ברשת לפני התעודה הראשונה שלו. עד עכשיו, כשלא הייתה
-- תמונת מלאי מלפני התעודה הראשונה, מלאי הפתיחה נחשב 0. אז מכירות של מלאי ישן נזקפות
-- לתעודה החדשה, אחוז המכירה יוצא גבוה מדי, והתראה מתפספסת. זה הכיוון המסוכן: התראה
-- שהתפספסה היא חלון החזרה לספק שנסגר.
--
-- נמדד על הקבצים האמיתיים (6 עד 9/12/2026, 95 פריטים שנקלטו): ל-44 מהם היה מלאי ברשת
-- לפני התעודה הראשונה, ו-91 מתוך 150 היחידות שנמכרו מאז היו נזקפות בטעות לתעודות החדשות.
--
-- ההגירה הזו מוסיפה רק את העמודות ואת העמודה ב-view. החישוב עצמו מתחלף ב-0038
-- (שם יש DELETE בתוך הפונקציות, ולכן היא קובץ נפרד). להריץ את שתיהן יחד, 0037 קודם.
--
-- opening_stock_basis: על מה נשען מלאי הפתיחה של הפריט.
--   snapshot_before   תמונת מלאי מלפני התעודה הראשונה. המצב הרגיל.
--   back_calculated   אין תמונה מלפני, ויש תמונה מיום התעודה או אחריה: מלאי הפתיחה חושב
--                     ממנה לאחור (פחות מה שנכנס מאז, ועוד מה שנמכר והוחזר לספק מאז).
--   unknown           אי אפשר לקבוע: אין אף תמונת מלאי, או שהיתרה של הפריט בתמונה אינה
--                     סבירה. בשורה כזו qty_sold = 0 ו-qty_remaining = כל הכמות: לא מציגים
--                     אחוז מכירה שאין לו בסיס, והשורה מתריעה לפני סוף החלון.
-- ברירת המחדל 'unknown': שורה שנכתבה בלי בסיס מפורש לעולם לא תיראה אמינה.
-- opening_qty: מלאי הפתיחה שהחישוב השתמש בו. ריק כשהבסיס unknown.

alter table mart.receipt_line_status
  add column opening_stock_basis text not null default 'unknown'
    constraint receipt_line_status_basis_check
    check (opening_stock_basis in ('snapshot_before', 'back_calculated', 'unknown')),
  add column opening_qty numeric(14,3);

comment on column mart.receipt_line_status.opening_stock_basis is
  'על מה נשען מלאי הפתיחה: snapshot_before, back_calculated או unknown. ב-unknown qty_sold הוא 0 ואינו מדידה.';
comment on column mart.receipt_line_status.opening_qty is
  'מלאי הפתיחה של הפריט ברשת (בלי מחסן איזון הספירות) שהחישוב השתמש בו. NULL כשהבסיס unknown.';

-- ה-view מקבל עמודה אחת נוספת בסופו. העמודות הקיימות, סדרן וההרשאות לא משתנים.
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
       d.discount_pct    as decision_discount_pct,
       s.opening_stock_basis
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

select app.assert_locked_down();
