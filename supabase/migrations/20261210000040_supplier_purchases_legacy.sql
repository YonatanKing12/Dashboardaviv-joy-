-- 0040 · היסטוריית רכש לפי ספק וחודש מהמערכת הישנה
--
-- הרכש במערכת החדשה נבנה מתעודות הכניסה שהצינור קולט (מ-6/12/2026). כדי שמסכי הספקים
-- יראו גם את השנים שלפני, הסיכום החודשי של המערכת הישנה (monthly_purchases, 2025 ו-2026)
-- נשמר כאן בטבלה משלו ומצורף לסיכום mart.supplier_purchases_monthly.
--
-- למה לא כתעודות כניסה ב-core.receipts: תעודה שם נכנסת לתור ה-FIFO של חלון ההחזרה
-- (mart.refresh_receipt_status). שורות חודשיות בלי מסמך, בלי יום ובלי מחסן היו משבשות את
-- מלאי הפתיחה של כל פריט שנקלט עכשיו, ואת ההתראות איתו.
--
-- חודש שיש בו גם סיכום ישן וגם תעודות מהצינור (דצמבר 2026): השניים מסוכמים. הסיכום הישן
-- של אותו חודש נטען ב-1/12 והצינור מתחיל ב-6/12, כך שאין חפיפה; הרכש של 2 עד 5/12 חסר.
--
-- שימו לב: בפונקציה יש DELETE (ריקון טבלת הסיכום לפני בנייה מחדש, כמו ב-0029).

create table core.supplier_purchases_legacy (
  supplier_id integer not null references core.suppliers(id),
  month       date not null check (extract(day from month) = 1),
  total       numeric(14,2) not null,
  qty         numeric(14,3),
  source      text not null,
  created_at  timestamptz not null default now(),
  primary key (supplier_id, month)
);
alter table core.supplier_purchases_legacy enable row level security;
comment on table core.supplier_purchases_legacy is
  'סך הרכש לספק ולחודש כפי שנרשם במערכת הישנה. קריאה בלבד: מזין את mart.supplier_purchases_monthly ואינו מתעדכן.';

create or replace function mart.refresh_supplier_purchases()
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_rows bigint;
begin
  delete from mart.supplier_purchases_monthly where true;
  insert into mart.supplier_purchases_monthly (supplier_id, month, receipts_total, returns_total, receipts_count)
  select x.supplier_id, x.month, sum(x.receipts_total), sum(x.returns_total), sum(x.receipts_count)
  from (
    select r.supplier_id, date_trunc('month', r.received_on)::date as month,
           coalesce(sum(rl.line_total) filter (where r.kind = 'receipt'), 0) as receipts_total,
           coalesce(sum(rl.line_total) filter (where r.kind = 'supplier_return'), 0) as returns_total,
           count(distinct r.id) filter (where r.kind = 'receipt') as receipts_count
    from core.receipts r
    join core.receipt_lines rl on rl.receipt_id = r.id
    group by r.supplier_id, 2
    union all
    select l.supplier_id, l.month, l.total, 0, 0
    from core.supplier_purchases_legacy l
  ) x
  group by x.supplier_id, x.month;
  get diagnostics v_rows = row_count;
  return v_rows;
end;
$$;

select app.assert_locked_down();
