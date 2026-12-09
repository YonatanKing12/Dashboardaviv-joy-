-- 0038 · mart: מלאי פתיחה אמין לקליטות, ושווי מלאי לפי מחיר הקנייה האחרון
--
-- שימו לב: בשתי הפונקציות שכאן יש DELETE (ריקון טבלת סיכום לפני בנייה מחדש, כמו
-- ב-0029, עם "where true"), ולכן ההגירה נפרדת מ-0037, שהיא תוספת בלבד. 0037 קודמת לה:
-- הפונקציה כותבת לעמודות ש-0037 מוסיפה. שתיהן אחרי 0032 (core.stores.is_stock_adjustment).
-- create or replace שומר על ההרשאות. אין שינוי בטבלאות.
--
-- ═════════ 1. mart.refresh_receipt_status: מלאי הפתיחה ═════════
--
-- מה לא השתנה: ה-FIFO עצמו (תור אספקה, מכירות ברמת הרשת, "אבוד" כשהתור ריק), וכש-
-- יש תמונת מלאי מלפני התעודה הראשונה של הפריט, מלאי הפתיחה נלקח ממנה כמו קודם.
--
-- מה השתנה:
--
-- א. מה נחשב "הרשת". כל המחסנים חוץ ממחסן איזון ספירות המלאי (core.stores.is_stock_adjustment,
--    הגירה 0032). היתרה שלו אינה מלאי: בקובץ האמיתי יש בו יתרות של מעל 1.6 מיליארד, וכ-36%
--    מהשורות שלו שליליות. עד עכשיו הוא נסכם יחד עם כולם. שאר המחסנים נספרים כולם, גם
--    תקולים ושימוש חברה, כי רק כך העברות בין מחסנים מתקזזות.
--
-- ב. יתרה לא סבירה. שורה אחת בסניף רגיל מחזיקה יתרה של מעל 110 מיליון, ועוד אחת מעל
--    100,000. נבדק מה הן: פריט שירות (הרחבת אחריות) ופריט חשבונאי (טרייד-אין), לא סחורה.
--    היתרה הגדולה הבאה אחריהן בכל הרשת היא 8,640. לכן הסף: פריט שיש לו בתמונה שורה
--    שערכה המוחלט 100,000 ומעלה, התמונה שלו אינה בסיס לחישוב, והבסיס שלו unknown.
--    (אותו סף בחישוב שווי המלאי, למטה.)
--
-- ג. אין תמונה מלפני התעודה הראשונה, ויש תמונה מיום התעודה או אחריה (back_calculated).
--    מלאי הפתיחה מחושב לאחור מהתמונה המוקדמת ביותר כזו:
--        מלאי פתיחה = יתרת הרשת בתמונה
--                     − מה שנכנס בתעודות כניסה מיום התעודה הראשונה עד יום התמונה
--                     + מה שנמכר באותם ימים
--                     + מה שהוחזר לספק באותם ימים
--    העברות בין מחסנים לא נכנסות: ברמת הרשת הן מתקזזות. תוצאה שלילית נחשבת 0, כמו
--    בתמונה מלפני. המכירות נספרות מיום התעודה הראשונה.
--    הימים כוללים את יום התמונה עצמו. נבדק על הקבצים האמיתיים: קובץ היתרות שנכתב בערב
--    8/12/2026 כולל את המכירות ואת הכניסות של 8/12 (126 מול 2, 19 מול 1 בצירופים שמבחינים
--    בין האפשרויות) ואינו כולל את של 9/12 (169 מול 38, 33 מול 1). כלומר תמונה של יום
--    כוללת את כל אותו יום, ולכן גם "תמונה מלפני" היא תמונה מיום מוקדם ממש מיום התעודה.
--    ההנחה שנשארה, מ-0031: הייצוא של קומקס רץ בערב ולפני חצות.
--
-- ד. אי אפשר לקבוע (unknown): אין אף תמונת מלאי, או שהיתרה אינה סבירה (ב). בשורה כזו
--    qty_sold = 0 ו-qty_remaining = כל הכמות. זה לא "לא נמכר כלום": זה "לא ידוע", והמסך
--    כותב זאת. כך השורה נשארת פתוחה, נספרת בכסף, ומתריעה לפני סוף חלון ההחזרה.
--
-- מה החישוב לאחור לא יודע (ולכן הוא מסומן במסך כחישוב):
--   - תיקוני ספירת מלאי שנעשו בין התעודה הראשונה לתמונה. הם לא נכתבים ל-core (0033).
--     על הקבצים האמיתיים: ב-6 מתוך 63 הפריטים שחושבו לאחור היה תיקון כזה בטווח, ואצלם
--     מלאי הפתיחה סוטה בגודל התיקון (1 עד 32 יחידות; בשניים מהם בדיוק הכמות שנקלטה).
--   - כניסות שאינן תעודת 270 (שורות DailyBuy בלי ספק).
--   - אם הייצוא של קומקס רץ אחרי חצות, התמונה נרשמת יום מאוחר מדי והחישוב זז ביום.
--
-- ═════════ 2. mart.refresh_product_stats: שווי המלאי ═════════
--
-- core.stock_daily.stock_value ריק: בקובץ היתרות אין עלות (0031). עד עכשיו
-- mart.product_stats.stock_value סכם את העמודה הריקה ויצא ריק תמיד. מעכשיו:
--        שווי = היתרה במחסנים שנספרים במלאי × עלות היחידה שבתוקף ביום התמונה
-- העלות היא core.unit_cost_on: בפועל מחיר הקנייה האחרון נטו (מחירון 5 ותעודות הכניסה, 0034).
-- core.stock_daily לא נכתב מחדש: עלות יכולה להגיע או להתעדכן אחרי התמונה, והשווי תמיד
-- מחושב מחדש מהמקור. השווי ריק (NULL, לא 0) כשאין עלות לפריט, כשהיתרה הנספרת אינה
-- חיובית (יתרות שליליות מתקזזות בתוך הפריט; פריט שנשאר שלילי אינו שווה כסף), או כשיש
-- לפריט שורה לא סבירה (100,000 ומעלה) במחסן שנספר. מחסן איזון הספירות לא נספר לעולם,
-- גם אם סומן "נספר במלאי". stock_qty_all נשאר כמו שהיה: כל המחסנים, כפי שבקובץ.
-- mart.product_store_stats.stock_value נשאר ריק: אף מסך אינו קורא אותו.

create or replace function mart.refresh_product_stats()
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_stock_date date;
  v_sales_date date;
  v_year_start date;
  v_rows       bigint := 0;
  v_n          bigint;
begin
  select max(stock_date) into v_stock_date from core.stock_daily;
  select max(sale_date) into v_sales_date from core.sales_daily;
  v_year_start := date_trunc('year', v_sales_date)::date;

  delete from mart.product_store_stats where true;
  insert into mart.product_store_stats
    (product_id, store_id, stock_qty, stock_value, sold_last_day, sold_7d, sold_30d, sold_90d, sold_150d, last_sale_date)
  select coalesce(st.product_id, sa.product_id), coalesce(st.store_id, sa.store_id),
         coalesce(st.qty, 0), st.stock_value,
         coalesce(sa.d1, 0), coalesce(sa.d7, 0), coalesce(sa.d30, 0), coalesce(sa.d90, 0), coalesce(sa.d150, 0),
         sa.last_sale_date
  from (
    select sd.product_id, sd.store_id, sd.qty, sd.stock_value
    from core.stock_daily sd
    where sd.stock_date = v_stock_date
  ) st
  full join (
    select s.product_id, s.store_id,
           sum(s.qty) filter (where s.sale_date = v_sales_date)       as d1,
           sum(s.qty) filter (where s.sale_date > v_sales_date - 7)   as d7,
           sum(s.qty) filter (where s.sale_date > v_sales_date - 30)  as d30,
           sum(s.qty) filter (where s.sale_date > v_sales_date - 90)  as d90,
           sum(s.qty)                                                 as d150,
           max(s.sale_date) filter (where s.qty > 0)                  as last_sale_date
    from core.sales_daily s
    where s.sale_date > v_sales_date - 150
    group by s.product_id, s.store_id
  ) sa on sa.product_id = st.product_id and sa.store_id = st.store_id;
  get diagnostics v_n = row_count; v_rows := v_rows + v_n;

  delete from mart.product_stats where true;
  insert into mart.product_stats
    (product_id, stock_qty, stock_qty_all, stock_value, sold_30d, sold_60d, sold_90d, sold_ytd, revenue_90d,
     last_sale_date, first_receipt_date, last_receipt_date, last_unit_cost, last_supplier_id)
  select p.id,
         coalesce(st.qty_counted, 0), coalesce(st.qty_all, 0),
         case when coalesce(st.implausible, false) or coalesce(st.qty_counted, 0) <= 0 then null
              else round(st.qty_counted * core.unit_cost_on(p.id, v_stock_date), 2) end,
         coalesce(sa.d30, 0), coalesce(sa.d60, 0), coalesce(sa.d90, 0), coalesce(sa.ytd, 0), coalesce(sa.rev90, 0),
         ls.last_sale_date, rc.first_on, rc.last_on, lr.unit_cost, lr.supplier_id
  from core.products p
  left join (
    select sd.product_id,
           sum(sd.qty) filter (where s.counts_in_inventory and not s.is_stock_adjustment) as qty_counted,
           sum(sd.qty)                                                                     as qty_all,
           -- יתרה לא סבירה במחסן שנספר: לפריט כזה לא מחושב שווי (אותו סף כמו ב-refresh_receipt_status)
           bool_or(abs(sd.qty) >= 100000)
             filter (where s.counts_in_inventory and not s.is_stock_adjustment)            as implausible
    from core.stock_daily sd
    join core.stores s on s.id = sd.store_id
    where sd.stock_date = v_stock_date
    group by sd.product_id
  ) st on st.product_id = p.id
  left join (
    select s.product_id,
           sum(s.qty) filter (where s.sale_date > v_sales_date - 30)     as d30,
           sum(s.qty) filter (where s.sale_date > v_sales_date - 60)     as d60,
           sum(s.qty) filter (where s.sale_date > v_sales_date - 90)     as d90,
           sum(s.qty) filter (where s.sale_date >= v_year_start)         as ytd,
           sum(s.revenue) filter (where s.sale_date > v_sales_date - 90) as rev90
    from core.sales_daily s
    where s.sale_date >= least(v_sales_date - 90, v_year_start)
    group by s.product_id
  ) sa on sa.product_id = p.id
  left join (
    select s.product_id, max(s.sale_date) as last_sale_date
    from core.sales_daily s
    where s.qty > 0
    group by s.product_id
  ) ls on ls.product_id = p.id
  left join (
    select rl.product_id, min(r.received_on) as first_on, max(r.received_on) as last_on
    from core.receipt_lines rl
    join core.receipts r on r.id = rl.receipt_id
    where r.kind = 'receipt'
    group by rl.product_id
  ) rc on rc.product_id = p.id
  left join (
    select distinct on (rl.product_id) rl.product_id, rl.unit_cost, r.supplier_id
    from core.receipt_lines rl
    join core.receipts r on r.id = rl.receipt_id
    where r.kind = 'receipt'
    order by rl.product_id, r.received_on desc, r.id desc, rl.line_no desc
  ) lr on lr.product_id = p.id
  where not p.is_pseudo
    and (st.product_id is not null or ls.product_id is not null or rc.product_id is not null);
  get diagnostics v_n = row_count; v_rows := v_rows + v_n;

  return v_rows;
end;
$$;

create or replace function mart.refresh_receipt_status(p_window_days integer default 120)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_as_of date;
  v_rows  bigint;
begin
  select coalesce(max(sale_date), app.today()) into v_as_of from core.sales_daily;

  delete from mart.receipt_line_status where true;

  insert into mart.receipt_line_status
    (receipt_line_id, receipt_id, doc_number, supplier_id, store_id, product_id, received_on, unit_cost,
     qty_received, qty_sold, qty_remaining, remaining_value, last_sale_date, as_of_date,
     opening_stock_basis, opening_qty)
  with tracked as (
    select distinct rl.product_id
    from core.receipt_lines rl
    join core.receipts r on r.id = rl.receipt_id
    where r.kind = 'receipt'
      and r.received_on > v_as_of - p_window_days
  ),
  supply as (
    select rl.id as receipt_line_id, r.id as receipt_id, r.doc_number, r.supplier_id, r.store_id,
           rl.product_id, r.received_on, rl.unit_cost, rl.qty,
           coalesce(sum(rl.qty) over (
             partition by rl.product_id
             order by r.received_on, r.id, rl.line_no
             rows between unbounded preceding and 1 preceding), 0) as supply_before
    from core.receipt_lines rl
    join core.receipts r on r.id = rl.receipt_id
    join tracked t on t.product_id = rl.product_id
    where r.kind = 'receipt'
  ),
  first_receipt as (
    select s.product_id, min(s.received_on) as first_on
    from supply s
    group by s.product_id
  ),
  anchor as (
    -- before_date: התמונה האחרונה מלפני התעודה הראשונה. after_date: המוקדמת ביותר מיום התעודה והלאה.
    select f.product_id, f.first_on,
           (select max(sd.stock_date) from core.stock_daily sd where sd.stock_date < f.first_on)  as before_date,
           (select min(sd.stock_date) from core.stock_daily sd where sd.stock_date >= f.first_on) as after_date
    from first_receipt f
  ),
  snap as (
    -- יתרת הרשת של הפריט בתמונה שנבחרה, בלי מחסן איזון הספירות. פריט בלי שורה: יתרה 0.
    select a.product_id, a.first_on, a.before_date, a.after_date,
           coalesce(n.qty, 0) as snap_qty, coalesce(n.implausible, false) as implausible
    from anchor a
    left join lateral (
      select sum(sd.qty) as qty, bool_or(abs(sd.qty) >= 100000) as implausible
      from core.stock_daily sd
      join core.stores st on st.id = sd.store_id
      where sd.product_id = a.product_id
        and sd.stock_date = coalesce(a.before_date, a.after_date)
        and not st.is_stock_adjustment
    ) n on true
  ),
  span as (
    -- רק לחישוב לאחור: מה קרה מיום התעודה הראשונה עד יום התמונה, כולל שניהם.
    select s.product_id,
           coalesce((select sum(rl.qty)
                     from core.receipt_lines rl
                     join core.receipts r on r.id = rl.receipt_id
                     where rl.product_id = s.product_id and r.kind = 'receipt'
                       and r.received_on between s.first_on and s.after_date), 0) as received,
           coalesce((select sum(rl.qty)
                     from core.receipt_lines rl
                     join core.receipts r on r.id = rl.receipt_id
                     where rl.product_id = s.product_id and r.kind = 'supplier_return'
                       and r.received_on between s.first_on and s.after_date), 0) as returned,
           coalesce((select sum(sa.qty)
                     from core.sales_daily sa
                     where sa.product_id = s.product_id
                       and sa.sale_date between s.first_on and s.after_date), 0) as sold
    from snap s
    where s.before_date is null and s.after_date is not null
  ),
  opening as (
    select s.product_id,
           case when s.implausible or (s.before_date is null and s.after_date is null) then 'unknown'
                when s.before_date is not null then 'snapshot_before'
                else 'back_calculated' end as basis,
           coalesce(s.before_date, s.first_on - 1) as sales_after,
           case when s.implausible or (s.before_date is null and s.after_date is null) then 0
                when s.before_date is not null then greatest(s.snap_qty, 0)
                else greatest(s.snap_qty - sp.received + sp.sold + sp.returned, 0) end as opening_qty
    from snap s
    left join span sp on sp.product_id = s.product_id
  ),
  demand as (
    select s.product_id, s.sale_date, sum(s.qty) as qty
    from core.sales_daily s
    join opening o on o.product_id = s.product_id
    where s.sale_date > o.sales_after
    group by s.product_id, s.sale_date
  ),
  events as (
    -- אספקה לפני מכירה באותו יום: סחורה שנכנסה היום יכולה להימכר היום
    select s.product_id, s.received_on as on_date, 0 as ord, s.qty as supply_qty, 0::numeric as demand_qty
    from supply s
    union all
    select d.product_id, d.sale_date, 1, 0::numeric, d.qty
    from demand d
  ),
  running as (
    select e.product_id, e.ord,
           sum(e.supply_qty) over w as supply_cum,
           sum(e.demand_qty) over w as demand_cum
    from events e
    window w as (partition by e.product_id order by e.on_date, e.ord
                 rows between unbounded preceding and current row)
  ),
  gap as (
    select r.product_id, max(r.demand_cum - r.supply_cum) as max_gap
    from running r
    where r.ord = 1
    group by r.product_id
  ),
  totals as (
    select d.product_id, sum(d.qty) as demand_total,
           max(d.sale_date) filter (where d.qty > 0) as last_sale_date
    from demand d
    group by d.product_id
  ),
  consumed as (
    select o.product_id, o.basis, o.opening_qty, t.last_sale_date,
           greatest(coalesce(t.demand_total, 0)
                    - greatest(coalesce(g.max_gap, 0) - o.opening_qty, 0), 0) as consumed_qty
    from opening o
    left join totals t on t.product_id = o.product_id
    left join gap g on g.product_id = o.product_id
  ),
  result as (
    select s.*, c.last_sale_date, c.basis,
           case when c.basis = 'unknown' then null else c.opening_qty end as opening_qty,
           -- unknown: לא משייכים מכירות לשורה. 0 כאן הוא "לא ידוע", לא מדידה.
           case when c.basis = 'unknown' then 0
                else least(s.qty, greatest(c.consumed_qty - c.opening_qty - s.supply_before, 0)) end as qty_sold
    from supply s
    join consumed c on c.product_id = s.product_id
  )
  select x.receipt_line_id, x.receipt_id, x.doc_number, x.supplier_id, x.store_id, x.product_id,
         x.received_on, x.unit_cost,
         x.qty, x.qty_sold, x.qty - x.qty_sold,
         round((x.qty - x.qty_sold) * x.unit_cost, 2),
         x.last_sale_date, v_as_of,
         x.basis, x.opening_qty
  from result x
  where x.received_on > v_as_of - p_window_days;

  get diagnostics v_rows = row_count;
  return v_rows;
end;
$$;

select app.assert_locked_down();
