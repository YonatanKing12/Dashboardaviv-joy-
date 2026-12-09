-- 0029 · mart: מחיקה מלאה של טבלת סיכום נכתבת עם תנאי מפורש
--
-- הריצה הראשונה של הצינור על המסד האמיתי נכשלה בשלב mart:
--   "ingest.refresh_mart: DELETE requires a WHERE clause"
-- הצינור מגיע למסד דרך ה-API, ושם טעונה ההרחבה safeupdate, שדוחה DELETE בלי WHERE.
-- שלוש פונקציות ריענון מרוקנות טבלת סיכום שלמה לפני שהן בונות אותה מחדש.
-- הלוגיקה לא השתנתה: "delete from x" הפך ל-"delete from x where true".
-- (במסד המקומי של הבדיקות ההרחבה אינה טעונה, ולכן זה לא נתפס שם.)
-- ההגדרות זהות ל-0014 פרט לשורות המחיקה. create or replace שומר על ההרשאות.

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
         coalesce(st.qty_counted, 0), coalesce(st.qty_all, 0), st.value_counted,
         coalesce(sa.d30, 0), coalesce(sa.d60, 0), coalesce(sa.d90, 0), coalesce(sa.ytd, 0), coalesce(sa.rev90, 0),
         ls.last_sale_date, rc.first_on, rc.last_on, lr.unit_cost, lr.supplier_id
  from core.products p
  left join (
    select sd.product_id,
           sum(sd.qty) filter (where s.counts_in_inventory)         as qty_counted,
           sum(sd.qty)                                              as qty_all,
           sum(sd.stock_value) filter (where s.counts_in_inventory) as value_counted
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
     qty_received, qty_sold, qty_remaining, remaining_value, last_sale_date, as_of_date)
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
    -- תמונת המלאי האחרונה שלפני התעודה הראשונה של הפריט
    select f.product_id, f.first_on,
           (select max(sd.stock_date) from core.stock_daily sd where sd.stock_date < f.first_on) as stock_date
    from first_receipt f
  ),
  opening as (
    select a.product_id,
           coalesce(a.stock_date, a.first_on - 1) as sales_after,
           greatest(coalesce((
             select sum(sd.qty) from core.stock_daily sd
             where sd.product_id = a.product_id and sd.stock_date = a.stock_date), 0), 0) as opening_qty
    from anchor a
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
    select o.product_id, o.opening_qty, t.last_sale_date,
           greatest(coalesce(t.demand_total, 0)
                    - greatest(coalesce(g.max_gap, 0) - o.opening_qty, 0), 0) as consumed_qty
    from opening o
    left join totals t on t.product_id = o.product_id
    left join gap g on g.product_id = o.product_id
  ),
  result as (
    select s.*, c.last_sale_date,
           least(s.qty, greatest(c.consumed_qty - c.opening_qty - s.supply_before, 0)) as qty_sold
    from supply s
    join consumed c on c.product_id = s.product_id
  )
  select x.receipt_line_id, x.receipt_id, x.doc_number, x.supplier_id, x.store_id, x.product_id,
         x.received_on, x.unit_cost,
         x.qty, x.qty_sold, x.qty - x.qty_sold,
         round((x.qty - x.qty_sold) * x.unit_cost, 2),
         x.last_sale_date, v_as_of
  from result x
  where x.received_on > v_as_of - p_window_days;

  get diagnostics v_rows = row_count;
  return v_rows;
end;
$$;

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
  select r.supplier_id, date_trunc('month', r.received_on)::date,
         coalesce(sum(rl.line_total) filter (where r.kind = 'receipt'), 0),
         coalesce(sum(rl.line_total) filter (where r.kind = 'supplier_return'), 0),
         count(distinct r.id) filter (where r.kind = 'receipt')
  from core.receipts r
  join core.receipt_lines rl on rl.receipt_id = r.id
  group by r.supplier_id, 2;
  get diagnostics v_rows = row_count;
  return v_rows;
end;
$$;

select app.assert_locked_down();
