-- 0042 · מדדי שכר של סניף מחושבים מנתוני קומקס הליליים (חישוב צל, לא קובע שכר)
--
-- עד היום מדדי הסניף (לשכר המנהלים) הוזנו מדוחות אקסל שבעל העסק מפיק בקומקס. כאן הם
-- מחושבים מ-core.sales_daily לפי אותן הגדרות (docs/PAYROLL_METRIC_SOURCES.md), ונכתבים
-- לטבלת צל: mart.store_metrics_auto. שום דבר לא נכתב ל-app.store_period_metrics עד
-- שההגדרה payroll.auto_store_metrics מופעלת (ברירת המחדל: כבויה), וגם אז רק לחודש
-- שכולו מהצינור, ורק למדד שלא הוזן ביד או מקובץ.
--
-- אומת מול הדוחות של 1 עד 9/12/2026: בסניפים שבהם הנתונים שלמים (אייסמול-דוכן, קאפמן)
-- קבוצה א׳, אוזניות הבית, יד שנייה והגדלת אחריות יוצאים זהים; מחזור ואביזרים בפער של
-- עד 4%, שמקורו בימים 1 עד 4/12 (נתוני המערכת הישנה, לא שלמים).
--
-- מדדי הסוכנים אינם כאן: שורות המכירה עם סוכן (KupaDoc) מכסות רק כ-86% מהמחזור.
-- שימו לב: בפונקציות יש DELETE (ריקון טבלת סיכום לפני בנייה מחדש, כמו ב-0029).

-- ───────── חשיבות של פריט (שדה בכרטיס הפריט בקומקס) ─────────
-- העמודה ה-18 ב-Prt.txt. הערך 10 הוא "חשיבות 3, בונוס אביזרים מסונן" (אומת מול הדוח).
-- נקראת ישירות מהשורות הגולמיות של הקובץ האחרון, בלי לשנות את קליטת הפריטים.
create table core.product_importance (
  product_id    integer primary key references core.products(id) on delete cascade,
  importance_id integer not null,
  updated_at    timestamptz not null default now()
);
alter table core.product_importance enable row level security;

-- ───────── אוזניות הבית: רשימה שבעל העסק בוחר ביד ─────────
create table app.payroll_house_items (
  product_id integer primary key references core.products(id) on delete cascade,
  added_at   timestamptz not null default now()
);
alter table app.payroll_house_items enable row level security;

insert into app.payroll_house_items (product_id)
select p.id from core.products p
where p.item_code in ('20160503001', '6931474792372', '194644057107', '194644057114',
                      '194644247249', '194644247287', '194644247348', '194644247393', '6973436040688')
on conflict do nothing;

-- ───────── מאיפה כל מדד ─────────
create table app.payroll_metric_sources (
  metric_key    text primary key references app.payroll_metric_defs(key),
  measure       text not null check (measure in ('revenue', 'qty', 'profit')),
  filter_kind   text not null check (filter_kind in ('all', 'departments', 'groups', 'importance', 'name_like', 'house_items')),
  -- departments: שמות מחלקות · groups: קודי קבוצה מוצגים · importance: מזהי חשיבות · name_like: חלק משם הפריט
  filter_values text[] not null default '{}',
  updated_at    timestamptz not null default now()
);
alter table app.payroll_metric_sources enable row level security;

insert into app.payroll_metric_sources (metric_key, measure, filter_kind, filter_values) values
  ('mazor',      'revenue', 'all',         '{}'),
  ('profit',     'profit',  'all',         '{}'),
  ('mazor_brzl', 'revenue', 'departments', array['מכשירים']),
  ('aviz',       'revenue', 'importance',  array['10']),
  ('grp_a',      'revenue', 'departments', array['טאבלטים', 'שעונים', 'קונסולות', 'שואבים', 'רחפנים', 'מצלמות']),
  ('ozen_bait',  'qty',     'house_items', '{}'),
  ('mgn_msck',   'qty',     'groups',      array['215']),
  ('yad2',       'revenue', 'groups',      array['201']),
  ('achrayut',   'revenue', 'name_like',   array['הגדלת'])
on conflict do nothing;

-- ───────── טבלת הצל ─────────
create table mart.store_metrics_auto (
  month              date not null check (extract(day from month) = 1),
  store_id           integer not null references core.stores(id),
  metric_key         text not null references app.payroll_metric_defs(key),
  value              numeric(14,3) not null,
  data_from          date not null,
  data_to            date not null,
  covers_whole_month boolean not null,   -- false: בחודש יש גם ימים מהמערכת הישנה, והערך חלקי
  computed_at        timestamptz not null default now(),
  primary key (month, store_id, metric_key)
);
alter table mart.store_metrics_auto enable row level security;
create policy store_metrics_auto_read on mart.store_metrics_auto for select to authenticated
  using ((select app.has_role(variadic array['owner'::app.user_role])));
grant select on mart.store_metrics_auto to authenticated;

insert into app.settings (key, value_type, value_bool, label, read_roles)
values ('payroll.auto_store_metrics', 'boolean', false,
        'מדדי הסניף בשכר מחושבים אוטומטית מקומקס (אחרי אימות מול הדוחות)', '{owner}')
on conflict (key) do nothing;

create or replace function mart.refresh_store_metrics_auto()
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_prt  bigint;
  v_rows bigint;
begin
  -- חשיבות: מהקובץ האחרון של Prt.txt ששורותיו שמורות.
  select max(coalesce(f.same_as_file_id, f.id)) into v_prt from raw.files f where f.kind = 'prt';
  if v_prt is not null and exists (select 1 from raw.file_lines l where l.file_id = v_prt) then
    delete from core.product_importance where true;
    insert into core.product_importance (product_id, importance_id)
    select p.id, btrim(l.fields[18])::integer
    from raw.file_lines l
    join core.products p on p.comax_item_id = btrim(l.fields[1])::integer
    where l.file_id = v_prt
      and btrim(l.fields[1]) ~ '^\d+$' and btrim(l.fields[18]) ~ '^\d+$'
    on conflict (product_id) do nothing;
  end if;

  delete from mart.store_metrics_auto where true;

  insert into mart.store_metrics_auto (month, store_id, metric_key, value, data_from, data_to, covers_whole_month)
  with months as (
    select date_trunc('month', d.sale_date)::date as month,
           min(d.sale_date) filter (where d.origin <> 'legacy') as data_from,
           max(d.sale_date) filter (where d.origin <> 'legacy') as data_to,
           bool_or(d.origin = 'legacy') as has_legacy
    from core.sales_daily d
    where d.sale_date >= date '2026-12-01'
    group by 1
    having count(*) filter (where d.origin <> 'legacy') > 0
  ),
  lines as (
    select m.month, m.data_from, m.data_to, m.has_legacy,
           d.store_id, d.qty, d.revenue, d.cost,
           p.id as product_id, p.name, dp.name as department_name, g.display_code as group_code, pi.importance_id
    from months m
    join core.sales_daily d on d.sale_date between m.data_from and m.data_to and d.origin <> 'legacy'
    join core.products p on p.id = d.product_id
    left join core.departments dp on dp.comax_id = p.department_id
    left join core.product_groups g on g.comax_id = p.group_id
    left join core.product_importance pi on pi.product_id = p.id
  )
  select l.month, l.store_id, s.metric_key,
         round(case s.measure
                 when 'revenue' then sum(l.revenue)
                 when 'qty'     then sum(l.qty)
                 else coalesce(sum(l.revenue - l.cost) filter (where l.cost is not null), 0)
               end, 3),
         l.data_from, l.data_to, not l.has_legacy
  from lines l
  join app.payroll_metric_sources s on
       s.filter_kind = 'all'
    or (s.filter_kind = 'departments' and l.department_name = any (s.filter_values))
    or (s.filter_kind = 'groups'      and l.group_code = any (s.filter_values))
    or (s.filter_kind = 'importance'  and l.importance_id::text = any (s.filter_values))
    or (s.filter_kind = 'name_like'   and exists (select 1 from unnest(s.filter_values) v where l.name like '%' || v || '%'))
    or (s.filter_kind = 'house_items' and exists (select 1 from app.payroll_house_items h where h.product_id = l.product_id))
  group by l.month, l.store_id, s.metric_key, s.measure, l.data_from, l.data_to, l.has_legacy;
  get diagnostics v_rows = row_count;

  -- כתיבה לשכר: רק כשההגדרה מופעלת, רק לחודש שכולו מהצינור, רק לתקופה פתוחה,
  -- ורק למדד שאין לו ערך או שהערך שלו כבר מהצינור. ערך ידני או מקובץ לא נדרס.
  if coalesce((select s.value_bool from app.settings s where s.key = 'payroll.auto_store_metrics'), false) then
    insert into app.store_period_metrics (period_id, store_id, metric_key, value, source)
    select p.id, a.store_id, a.metric_key, a.value, 'pipeline'
    from mart.store_metrics_auto a
    join app.payroll_periods p on p.month = a.month and p.status in ('draft', 'active')
    where a.covers_whole_month
    on conflict (period_id, store_id, metric_key) do update
      set value = excluded.value
      where app.store_period_metrics.source = 'pipeline' and app.store_period_metrics.value is distinct from excluded.value;
  end if;

  return v_rows;
end;
$$;

create or replace function mart.refresh_all(p_since date default null)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_out    jsonb := '[]'::jsonb;
  v_t      timestamptz;
  v_n      bigint;
  v_window integer;
begin
  -- פרמטר תפעולי בלבד (כמה אחורה לחשב); אינו משפיע על המספרים עצמם.
  select coalesce(s.value_number, 120)::integer into v_window
  from (select 1) one
  left join app.settings s on s.key = 'receipts.status_window_days';

  v_t := clock_timestamp();
  v_n := mart.refresh_sales(p_since);
  v_out := v_out || jsonb_build_object('step', 'sales', 'rows', v_n,
             'ms', round(extract(epoch from clock_timestamp() - v_t) * 1000));

  v_t := clock_timestamp();
  v_n := mart.refresh_agent_sales(p_since);
  v_out := v_out || jsonb_build_object('step', 'agent_sales', 'rows', v_n,
             'ms', round(extract(epoch from clock_timestamp() - v_t) * 1000));

  v_t := clock_timestamp();
  v_n := mart.refresh_product_stats();
  v_out := v_out || jsonb_build_object('step', 'product_stats', 'rows', v_n,
             'ms', round(extract(epoch from clock_timestamp() - v_t) * 1000));

  v_t := clock_timestamp();
  v_n := mart.refresh_receipt_status(v_window);
  v_out := v_out || jsonb_build_object('step', 'receipt_status', 'rows', v_n,
             'ms', round(extract(epoch from clock_timestamp() - v_t) * 1000));

  v_t := clock_timestamp();
  v_n := mart.refresh_supplier_purchases();
  v_out := v_out || jsonb_build_object('step', 'supplier_purchases', 'rows', v_n,
             'ms', round(extract(epoch from clock_timestamp() - v_t) * 1000));

  v_t := clock_timestamp();
  v_n := mart.refresh_store_metrics_auto();
  v_out := v_out || jsonb_build_object('step', 'store_metrics_auto', 'rows', v_n,
             'ms', round(extract(epoch from clock_timestamp() - v_t) * 1000));

  v_n := mart.refresh_data_status();
  return v_out;
end;
$$;

revoke all on function mart.refresh_store_metrics_auto() from public, anon, authenticated;
grant execute on function mart.refresh_store_metrics_auto() to service_role;

select app.assert_locked_down();
