-- העברת ההיסטוריה (סבב 1) כ-SQL: 04_verify · בדיקות אחרי ההעברה. קורא בלבד.
--
-- מחזיר שורה אחת עם עמודת report (jsonb):
--   sales_daily_by_origin, sales_day_reported_by_origin   ספירות וסכומים לפי origin
--   monthly            לכל חודש: legacy_archive.item_daily_sales מול שורות 'legacy' ב-core.sales_daily
--   reported           legacy_archive.daily_sales מול שורות 'legacy' ב-core.sales_day_reported
--   mart               המחזור ב-mart.sales_daily_store מול core.sales_daily (בלי פריטים חשבונאיים)
--   assert_locked_down ok = true אם select app.assert_locked_down() עבר; אחרת ok = false והשגיאה
-- ההפרש החודשי בין הישן לחדש אמור להיות שווה לסכום הדילוגים שבדוח של 02_apply.

create or replace function pg_temp.lm_locked_down() returns jsonb language plpgsql
set search_path = pg_catalog, pg_temp as $lm$
begin
  perform app.assert_locked_down();
  return jsonb_build_object('ok', true);
exception when others then
  return jsonb_build_object('ok', false, 'error', sqlerrm);
end;
$lm$;

-- מספר מעוגל לדוח. NaN ואינסוף הופכים ל-NULL, כי ב-JSON אין להם ייצוג.
create or replace function pg_temp.lm_j(x numeric, digits integer) returns numeric language sql immutable as $lm$
  select case when x is null or x in ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric) then null else round(x, digits) end
$lm$;

select jsonb_build_object(
  'sales_daily_by_origin', coalesce((
    select jsonb_object_agg(g.origin, jsonb_build_object('rows', g.n, 'qty', g.qty, 'revenue', g.revenue,
                                                         'first_date', g.first_date, 'last_date', g.last_date))
    from (select s.origin, count(*) as n, sum(s.qty) as qty, sum(s.revenue) as revenue,
                 min(s.sale_date) as first_date, max(s.sale_date) as last_date
          from core.sales_daily s group by s.origin) g), '{}'::jsonb),
  'sales_day_reported_by_origin', coalesce((
    select jsonb_object_agg(g.origin, jsonb_build_object('rows', g.n, 'revenue', g.revenue, 'with_profit', g.with_profit,
                                                         'without_profit', g.n - g.with_profit,
                                                         'first_date', g.first_date, 'last_date', g.last_date))
    from (select r.origin, count(*) as n, sum(r.revenue) as revenue, count(r.profit) as with_profit,
                 min(r.sale_date) as first_date, max(r.sale_date) as last_date
          from core.sales_day_reported r group by r.origin) g), '{}'::jsonb),
  'monthly', coalesce((
    select jsonb_agg(jsonb_build_object(
             'month', m.mon,
             'legacy', jsonb_build_object('rows', m.l_rows, 'qty', pg_temp.lm_j(m.l_qty, 3), 'revenue', pg_temp.lm_j(m.l_rev, 2)),
             'new', jsonb_build_object('rows', m.n_rows, 'qty', pg_temp.lm_j(m.n_qty, 3), 'revenue', pg_temp.lm_j(m.n_rev, 2)),
             'diff', jsonb_build_object('rows', m.l_rows - m.n_rows, 'qty', pg_temp.lm_j(m.l_qty - m.n_qty, 3),
                                        'revenue', pg_temp.lm_j(m.l_rev - m.n_rev, 2))) order by m.mon collate "C")
    from (
      select u.mon, sum(u.l_rows)::bigint as l_rows, sum(u.l_qty) as l_qty, sum(u.l_rev) as l_rev,
             sum(u.n_rows)::bigint as n_rows, sum(u.n_qty) as n_qty, sum(u.n_rev) as n_rev
      from (
        select coalesce(to_char(s.sale_date, 'YYYY-MM'), '(בלי תאריך)') as mon,
               count(*) as l_rows, coalesce(sum(s.qty), 0)::numeric as l_qty, coalesce(sum(s.total_amount), 0)::numeric as l_rev,
               0::bigint as n_rows, 0::numeric as n_qty, 0::numeric as n_rev
        from legacy_archive.item_daily_sales s group by 1
        union all
        select to_char(s.sale_date, 'YYYY-MM'), 0, 0, 0, count(*), sum(s.qty), sum(s.revenue)
        from core.sales_daily s where s.origin = 'legacy' group by 1
      ) u
      group by u.mon
    ) m), '[]'::jsonb),
  'reported', jsonb_build_object(
    'legacy', (select jsonb_build_object('rows', count(*), 'revenue', pg_temp.lm_j(coalesce(sum(d.total_revenue), 0)::numeric, 2))
               from legacy_archive.daily_sales d),
    'new', (select jsonb_build_object('rows', count(*), 'revenue', coalesce(sum(r.revenue), 0),
                                      'with_profit', count(r.profit), 'without_profit', count(*) - count(r.profit))
            from core.sales_day_reported r where r.origin = 'legacy')),
  'mart', jsonb_build_object(
    'sales_daily_store_revenue', (select coalesce(sum(d.revenue), 0) from mart.sales_daily_store d),
    'core_sales_daily_revenue', (select coalesce(sum(s.revenue), 0)
                                 from core.sales_daily s join core.products p on p.id = s.product_id where not p.is_pseudo),
    'sales_monthly_network_first_month', (select min(n.month) from mart.sales_monthly_network n)),
  'assert_locked_down', pg_temp.lm_locked_down()
) as report;
