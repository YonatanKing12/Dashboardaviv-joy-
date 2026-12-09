-- העברת ההיסטוריה (סבב 1) כ-SQL: 02_apply · כותב למסד החדש.
--
-- מתי: טבלאות המסד הישן הועתקו כמו שהן לסכמה legacy_archive בתוך המסד החדש.
-- הסדר: 01_dry_run → 02_apply → 03_refresh_mart → 04_verify. ראו docs/LEGACY_MIGRATION.md.
--
-- הקובץ הזה הוא תרגום של scripts/migrate-legacy (mapping.mjs + migrate.mjs) ל-SQL, כלל מול כלל.
-- החלק שמעל השורה "RUN" זהה תו לתו ב-01_dry_run.sql וב-02_apply.sql (יש על זה בדיקה).
-- כל השלבים רצים בטרנזקציה אחת: stores → employees → products → sales → reported.
-- נכתבות רק שורות שמקורן בהעברה. מחסן, עובד או מוצר קיים לא מתעדכן; שורה שה-origin שלה
-- אינו 'legacy' לא משתנה (נבדק לפני סגירת הטרנזקציה). ריצה שנייה לא משנה דבר.
-- השורה האחרונה מחזירה שורה אחת עם עמודת report (jsonb): מה שנמצא עכשיו בטבלאות, באותו
-- מבנה של ה-dry-run. בשלבים stores, employees ו-products המפתח to_write הוא מה שנכתב בריצה הזו.

-- ═════════════════════════ טבלאות עבודה זמניות (pg_temp בלבד) ═════════════════════════
drop table if exists pg_temp.lm_stores, pg_temp.lm_products, pg_temp.lm_code_index, pg_temp.lm_store_plan,
  pg_temp.lm_agent_plan, pg_temp.lm_checked, pg_temp.lm_resolved, pg_temp.lm_wanted, pg_temp.lm_final,
  pg_temp.lm_sales_plan, pg_temp.lm_new_sales, pg_temp.lm_reported_src, pg_temp.lm_reported_plan;

-- המחסנים והמוצרים כפי שהשלב הנוכחי רואה אותם. ב-dry-run נוספים אליהם אלה שהיו נוצרים (id שלילי).
create temp table lm_stores (id integer primary key, comax_code integer, comax_store_id integer, name text);
create temp table lm_products (id integer primary key, comax_item_id integer, item_code text);
create index lm_products_item_idx on pg_temp.lm_products (comax_item_id);
create temp table lm_code_index (code text primary key, n_comax integer not null, comax_id integer, legacy_id integer);
create temp table lm_store_plan (rn bigint primary key, status text not null, code double precision, name text);
create temp table lm_agent_plan (rn bigint primary key, status text not null, code text, name text, is_active boolean, hired_on date);
-- שורה לכל שורת item_daily_sales אחרי בדיקת תאריך, מחסן ומספרים (checkSaleRow).
create temp table lm_checked (
  seq bigint primary key, d text, mon text not null, space text not null, src text not null, store_id integer,
  reason text, q double precision not null, r double precision not null, pkey text not null, pint integer, pname text not null);
create temp table lm_resolved (seq bigint primary key, product_id integer, pstatus text not null);
create temp table lm_wanted (space text not null, pkey text not null, pint integer, first_seq bigint not null, name text not null,
  primary key (space, pkey));
create temp table lm_final (
  seq bigint primary key, d text, mon text not null, src text not null, space text not null, store_id integer,
  product_id integer, q double precision not null, r double precision not null, passed boolean not null, reason text);
create temp table lm_sales_plan (
  sale_date date not null, store_id integer not null, product_id integer not null,
  qty numeric(14,3) not null, revenue numeric(14,2) not null, primary key (sale_date, store_id, product_id));
create temp table lm_new_sales (d text not null, store_id integer not null, n bigint not null, qty numeric not null, revenue numeric not null);
create temp table lm_reported_src (
  seq bigint primary key, d text, src text not null, rev double precision, profit double precision, qty double precision, reason text);
create temp table lm_reported_plan (
  sale_date date primary key, revenue numeric(14,2) not null, profit numeric(14,2), qty numeric(14,3), source_ref text);

-- ═════════════════════════ פונקציות עזר (pg_temp בלבד) ═════════════════════════

-- text() של mapping.mjs: ריק במקום NULL, וחיתוך רווחים כמו String.prototype.trim של JavaScript.
create or replace function pg_temp.lm_text(v text) returns text language sql immutable as $lm$
  select coalesce(btrim(v, E'\t\n\x0B\f\r ' || chr(160) || chr(5760) || chr(8192) || chr(8193) || chr(8194) || chr(8195)
    || chr(8196) || chr(8197) || chr(8198) || chr(8199) || chr(8200) || chr(8201) || chr(8202) || chr(8232) || chr(8233)
    || chr(8239) || chr(8287) || chr(12288) || chr(65279)), '')
$lm$;

-- toNumber() של mapping.mjs: מספר סופי או NULL. החשבון נעשה ב-double precision, כמו ב-JavaScript.
create or replace function pg_temp.lm_num(v text) returns double precision language sql immutable as $lm$
  select case
    when v is null then null
    when pg_temp.lm_text(v) !~ '^[+-]?([0-9]+[.]?[0-9]*|[.][0-9]+)([eE][+-]?[0-9]{1,3})?$' then null
    when abs(pg_temp.lm_text(v)::numeric) >= 1e308 then null
    when abs(pg_temp.lm_text(v)::numeric) < 1e-300 then 0
    else pg_temp.lm_text(v)::numeric::double precision
  end
$lm$;

-- round2() / round3() של mapping.mjs: Math.round((n + Number.EPSILON) * scale) / scale. scale הוא 100 או 1000.
-- Math.round מעגל חצי כלפי מעלה (גם במספר שלילי), ולכן זה לא round() של numeric.
create or replace function pg_temp.lm_round(x double precision, scale double precision) returns double precision
language sql immutable as $lm$
  select (case
            when (x + '2.220446049250313e-16'::double precision) * scale
                 - floor((x + '2.220446049250313e-16'::double precision) * scale) >= 0.5
              then floor((x + '2.220446049250313e-16'::double precision) * scale) + 1
            else floor((x + '2.220446049250313e-16'::double precision) * scale)
          end) / scale
$lm$;

-- מספר מעוגל לדוח. NaN ואינסוף הופכים ל-NULL, כי ב-JSON אין להם ייצוג.
create or replace function pg_temp.lm_out(x double precision, scale double precision) returns numeric
language sql immutable as $lm$
  select case
    when x is null or x = 'NaN'::double precision or abs(x) = 'Infinity'::double precision then null
    else pg_temp.lm_round(x, scale)::numeric
  end
$lm$;

-- isMigratableDate() של mapping.mjs: 'YYYY-MM-DD' מ-2015 והלאה (האילוץ על התאריך ב-core).
create or replace function pg_temp.lm_is_date(v text) returns boolean language sql immutable as $lm$
  select coalesce(v ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' and v >= '2015-01-01' collate "C", false)
$lm$;

-- SOURCE_PRIORITY + sourceRank() של mapping.mjs: סדר העדיפות בין המקורות (עמודת source) של
-- item_daily_sales, לכלל "מקור אחד ליום" (DATA_MODEL 7.1 סעיף 5). הראשון ברשימה גובר; '' = SFTP.
-- למה: אותו יום מכוסה לעיתים קרובות בכמה אצוות ייבוא, וכל אצווה היא העתק שלם של מכירות היום.
-- נמדד על הנתונים האמיתיים: ב-130 ימים יש יותר ממקור אחד, ובלי הכלל יוני עד ספטמבר 2026 יוצאים
-- בערך כפול מהמחזור המדווח (יוני: 15.56 מיליון במקום 7.74 מיליון). בחירה של מקור אחד ליום בסדר
-- הזה בדיוק מביאה כל חודש מ-2025-01 עד 2026-08 לסטייה של עד 0.2% מהסכום היומי המדווח הישן.
-- מקור שאינו ברשימה מקבל את המקום שאחרי האחרון; בין שניים כאלה מכריע שם המקור ב-collate "C".
create or replace function pg_temp.lm_source_rank(src text) returns integer language sql immutable as $lm$
  select coalesce(array_position(array['', 'komax-29sep2026', 'komax-6jun2026', 'komax-10627-2026-09-17'], src), 5)
$lm$;

-- Math.abs(diff) > tolerance(rows, unit) של report.mjs: עיגול לשורה יכול להזיז סכום בחצי יחידה
-- אחרונה לכל שורה. ב-JavaScript כל השוואה מול NaN היא false; ב-Postgres NaN גדול מכל מספר.
create or replace function pg_temp.lm_exceeds(diff double precision, n bigint, unit double precision) returns boolean
language sql immutable as $lm$
  select diff <> 'NaN'::double precision and abs(diff) > unit / 2 * greatest(n, 1) + unit
$lm$;

-- buildProductIndex() + resolveProduct() של mapping.mjs, לכל שורה שעברה את checkSaleRow.
-- pstatus: ok | missing | bad_product_id | ambiguous_item_code.
create or replace function pg_temp.lm_resolve_products() returns void language plpgsql
set search_path = pg_catalog, pg_temp as $lm$
begin
  delete from pg_temp.lm_code_index where true;
  insert into pg_temp.lm_code_index (code, n_comax, comax_id, legacy_id)
  select p.code,
         count(*) filter (where p.comax_item_id is not null),
         min(p.id) filter (where p.comax_item_id is not null),
         max(p.id) filter (where p.comax_item_id is null)
  from (select x.id, x.comax_item_id, pg_temp.lm_text(x.item_code) as code from pg_temp.lm_products x) p
  where p.code <> ''
  group by p.code;
  analyze pg_temp.lm_code_index;

  delete from pg_temp.lm_resolved where true;
  insert into pg_temp.lm_resolved (seq, product_id, pstatus)
  select c.seq,
         case
           when c.pkey = '' then null
           when c.space = 'internal' then pi.id
           when ci.n_comax = 1 then ci.comax_id
           when ci.n_comax = 0 then ci.legacy_id
         end,
         case
           when c.pkey = '' then 'bad_product_id'
           when c.space = 'internal' then
             case when c.pint is null then 'bad_product_id' when pi.id is null then 'missing' else 'ok' end
           when ci.code is null then 'missing'
           when ci.n_comax = 1 then 'ok'
           when ci.n_comax > 1 then 'ambiguous_item_code'
           when ci.legacy_id is null then 'missing'
           else 'ok'
         end
  from pg_temp.lm_checked c
  left join pg_temp.lm_products pi on c.space = 'internal' and pi.comax_item_id = c.pint
  left join pg_temp.lm_code_index ci on c.space = 'code' and ci.code = c.pkey
  where c.reason is null;
  analyze pg_temp.lm_resolved;
end;
$lm$;

-- ═════════════════════════ ההעברה עצמה ═════════════════════════
-- p_apply = false: לא נוגע בשום טבלה שאינה זמנית (01 מריץ אותה בטרנזקציה READ ONLY).
-- p_apply = true:  כותב. הקורא אחראי לטרנזקציה.
create or replace function pg_temp.lm_migrate_round1(p_apply boolean) returns jsonb language plpgsql
set search_path = pg_catalog, pg_temp as $lm$
declare
  v_n            bigint;
  v_planned      bigint;
  v_written      bigint;
  v_inserted     bigint;
  v_updated      bigint;
  v_deleted      bigint;
  v_total        bigint;
  v_fp_before    text;
  v_fp_after     text;
  v_missing      text;
  v_full_access  boolean;
  v_since_before date;
  v_since_after  date;
  v_stores       jsonb;
  v_employees    jsonb;
  v_products     jsonb;
  v_sales        jsonb;
  v_reported     jsonb;
  v_monthly      jsonb;
  v_flagged      bigint;
  v_unexplained  bigint;
  v_by_store     jsonb;
  v_store_flag   bigint;
begin
  -- ── בדיקות לפני הריצה (preflight של migrate.mjs) ──
  select string_agg(t.name, ', ' order by t.name) into v_missing
  from unnest(array['legacy_archive.warehouses_config', 'legacy_archive.agents', 'legacy_archive.products',
                    'legacy_archive.item_daily_sales', 'legacy_archive.daily_sales']) as t(name)
  where to_regclass(t.name) is null;
  if v_missing is not null then
    raise exception 'טבלאות המסד הישן חסרות בסכמה legacy_archive: %. הסקריפט לא רץ.', v_missing;
  end if;
  if to_regclass('core.sales_daily') is null or to_regprocedure('app.assert_locked_down()') is null then
    raise exception 'במסד הזה אין core.sales_daily ו-app.assert_locked_down. ההגירות של Compass לא הורצו בו; הסקריפט לא רץ.';
  end if;
  -- בלי עקיפת RLS הקריאות היו חוזרות ריקות בלי שגיאה, והתוכנית הייתה שגויה.
  select coalesce((select r.rolsuper or r.rolbypassrls from pg_catalog.pg_roles r where r.rolname = current_user), false)
         or coalesce((select t.tableowner = current_user from pg_catalog.pg_tables t
                      where t.schemaname = 'core' and t.tablename = 'sales_daily'), false)
  into v_full_access;
  if not v_full_access then
    raise exception 'המשתמש הנוכחי אינו בעל הטבלאות ואינו עוקף RLS. להריץ כמשתמש postgres של הפרויקט.';
  end if;
  select string_agg(c.relname, ', ' order by c.relname) into v_missing
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'legacy_archive'
    and c.relname in ('warehouses_config', 'agents', 'products', 'item_daily_sales', 'daily_sales')
    and c.relrowsecurity
    and not coalesce((select r.rolsuper or r.rolbypassrls from pg_catalog.pg_roles r where r.rolname = current_user), false)
    and (c.relforcerowsecurity or pg_catalog.pg_get_userbyid(c.relowner) <> current_user);
  if v_missing is not null then
    raise exception 'RLS מסתיר מהמשתמש הנוכחי שורות ב-legacy_archive (%). הסקריפט לא רץ.', v_missing;
  end if;

  -- תאריך כטקסט תמיד 'YYYY-MM-DD', כמו שהכלי ב-Node קיבל אותו.
  perform set_config('datestyle', 'ISO, YMD', true);

  -- "where true": במסד האמיתי safeupdate דוחה DELETE בלי WHERE.
  delete from pg_temp.lm_stores where true;
  delete from pg_temp.lm_products where true;
  delete from pg_temp.lm_store_plan where true;
  delete from pg_temp.lm_agent_plan where true;
  delete from pg_temp.lm_checked where true;
  delete from pg_temp.lm_wanted where true;
  delete from pg_temp.lm_final where true;
  delete from pg_temp.lm_sales_plan where true;
  delete from pg_temp.lm_new_sales where true;
  delete from pg_temp.lm_reported_src where true;
  delete from pg_temp.lm_reported_plan where true;

  if p_apply then
    select least((select min(s.sale_date) from core.sales_daily s where s.origin = 'legacy'),
                 (select min(r.sale_date) from core.sales_day_reported r where r.origin = 'legacy'))
    into v_since_before;
  end if;

  -- ═════════ שלב stores: warehouses_config → core.stores (planStores) ═════════
  insert into pg_temp.lm_stores (id, comax_code, comax_store_id, name)
  select s.id, s.comax_code, s.comax_store_id, s.name from core.stores s;

  insert into pg_temp.lm_store_plan (rn, status, code, name)
  select t.rn,
         case
           when t.code is null then 'store_no_code'
           when t.existing then 'already_there'
           when t.first_named is null or t.rn < t.first_named then 'store_no_name'
           when t.rn = t.first_named then 'insert'
           else 'already_there'
         end,
         t.code, t.name
  from (
    select c.rn, c.code, c.name,
           exists (select 1 from pg_temp.lm_stores e where e.comax_code = c.code) as existing,
           min(c.rn) filter (where c.name <> '') over (partition by c.code) as first_named
    from (
      select w.rn, w.name, case when w.code_f = floor(w.code_f) then w.code_f end as code
      from (
        select row_number() over (order by x.id, x.ctid) as rn,
               pg_temp.lm_num(x.id::text) as code_f,
               pg_temp.lm_text(x.name::text) as name
        from legacy_archive.warehouses_config x
      ) w
    ) c
  ) t;

  select count(*) into v_planned from pg_temp.lm_store_plan p where p.status = 'insert';
  v_written := v_planned;
  if p_apply then
    insert into core.stores (comax_code, name)
    select p.code::integer, p.name from pg_temp.lm_store_plan p where p.status = 'insert' order by p.rn
    on conflict (comax_code) do nothing;
    get diagnostics v_written = row_count;
    delete from pg_temp.lm_stores where true;
    insert into pg_temp.lm_stores (id, comax_code, comax_store_id, name)
    select s.id, s.comax_code, s.comax_store_id, s.name from core.stores s;
  else
    insert into pg_temp.lm_stores (id, comax_code, comax_store_id, name)
    select (-row_number() over (order by p.rn))::integer, p.code::integer, null, p.name
    from pg_temp.lm_store_plan p where p.status = 'insert';
  end if;
  analyze pg_temp.lm_stores;

  select jsonb_build_object(
           'legacy_rows', (select count(*) from pg_temp.lm_store_plan),
           'to_write', v_written,
           'already_there', (select count(*) from pg_temp.lm_store_plan p where p.status = 'already_there'),
           'skipped', (select count(*) from pg_temp.lm_store_plan p where left(p.status, 6) = 'store_'),
           'skipped_by_reason', coalesce((select jsonb_object_agg(g.status, g.n)
                                          from (select p.status, count(*) as n from pg_temp.lm_store_plan p
                                                where left(p.status, 6) = 'store_' group by p.status) g), '{}'::jsonb))
  into v_stores;

  -- ═════════ שלב employees: agents → core.employees (planEmployees) ═════════
  insert into pg_temp.lm_agent_plan (rn, status, code, name, is_active, hired_on)
  select t.rn,
         case
           when t.code = '' then 'agent_no_code'
           when t.rn > t.first_rn then 'agent_duplicate_code'
           when t.existing then 'already_there'
           when t.name = '' then 'agent_no_name'
           else 'insert'
         end,
         t.code, t.name, t.is_active,
         case when pg_temp.lm_is_date(t.hire_date) then t.hire_date::date end
  from (
    select a.rn, a.code, a.name, a.is_active, a.hire_date,
           min(a.rn) over (partition by a.code) as first_rn,
           exists (select 1 from core.employees e where pg_temp.lm_text(e.comax_agent_code) = a.code) as existing
    from (
      select row_number() over (order by x.id, x.ctid) as rn,
             pg_temp.lm_text(x.comax_id::text) as code,
             pg_temp.lm_text(x.full_name::text) as name,
             not coalesce(pg_typeof(x.is_active) = 'boolean'::regtype and x.is_active::text = 'false', false) as is_active,
             x.hire_date::text as hire_date
      from legacy_archive.agents x
    ) a
  ) t;

  select count(*) into v_planned from pg_temp.lm_agent_plan p where p.status = 'insert';
  v_written := v_planned;
  if p_apply then
    insert into core.employees (comax_agent_code, full_name, is_active, hired_on)
    select p.code, p.name, p.is_active, p.hired_on from pg_temp.lm_agent_plan p where p.status = 'insert' order by p.rn
    on conflict (comax_agent_code) do nothing;
    get diagnostics v_written = row_count;
  end if;

  select jsonb_build_object(
           'legacy_rows', (select count(*) from pg_temp.lm_agent_plan),
           'to_write', v_written,
           'already_there', (select count(*) from pg_temp.lm_agent_plan p where p.status = 'already_there'),
           'skipped', (select count(*) from pg_temp.lm_agent_plan p where left(p.status, 6) = 'agent_'),
           'skipped_by_reason', coalesce((select jsonb_object_agg(g.status, g.n)
                                          from (select p.status, count(*) as n from pg_temp.lm_agent_plan p
                                                where left(p.status, 6) = 'agent_' group by p.status) g), '{}'::jsonb))
  into v_employees;

  -- ═════════ שלב products: products + item_daily_sales → core.products (planProducts) ═════════
  -- המיפוי של מזהי המוצרים נשען על Prt (DATA_MODEL 7.1 סעיף 2).
  if not exists (select 1 from core.products p where p.comax_item_id is not null) then
    raise exception 'במסד החדש אין אף מוצר מ-Prt.txt. להריץ קודם את הצינור של קומקס פעם אחת, ואז להריץ שוב.';
  end if;

  insert into pg_temp.lm_products (id, comax_item_id, item_code)
  select p.id, p.comax_item_id, p.item_code from core.products p;
  analyze pg_temp.lm_products;

  -- checkSaleRow: תאריך, מחסן לפי source בלבד (7.1 סעיף 1), ומספרים. seq הוא סדר השורות בטבלה.
  -- מקור אחד ליום (planDaySources): win הוא המקור העדיף מבין המקורות של אותו יום, על השורות כמו
  -- שהן, לפני זיהוי מחסן ומוצר. שורה ממקור אחר מדולגת מיד אחרי בדיקת התאריך.
  insert into pg_temp.lm_checked (seq, d, mon, space, src, store_id, reason, q, r, pkey, pint, pname)
  select y.seq, y.d,
         case when y.d ~ '^[0-9]{4}-[0-9]{2}' then substr(y.d, 1, 7) else '(בלי תאריך)' end,
         y.space, y.src,
         case when y.reason is null then y.store_id end,
         y.reason,
         case when y.reason = 'bad_number' then 0 else coalesce(y.qty, 0) end,
         case when y.reason = 'bad_number' then 0 else coalesce(y.rev, 0) end,
         y.pkey,
         case when y.pkey ~ '^[0-9]{1,9}$' then y.pkey::integer end,
         y.pname
  from (
    select x.*, coalesce(si.id, sc.id) as store_id,
           case
             when not pg_temp.lm_is_date(x.d) then 'date_out_of_range'
             when x.src <> x.win then 'superseded_by_better_source'
             when x.wh_null then 'no_store'
             when coalesce(si.id, sc.id) is null then
               case when x.space = 'internal' then 'unknown_store_internal' else 'unknown_store_code' end
             when x.qty is null or x.rev is null or abs(x.qty) >= 1e11 or abs(x.rev) >= 1e12 then 'bad_number'
           end as reason
    from (
      select row_number() over (order by s.ctid) as seq,
             s.sale_date::text as d,
             s.warehouse_id is null as wh_null,
             pg_temp.lm_num(s.warehouse_id::text) as wh,
             pg_temp.lm_text(s.source::text) as src,
             first_value(pg_temp.lm_text(s.source::text)) over (partition by s.sale_date order by
               pg_temp.lm_source_rank(pg_temp.lm_text(s.source::text)), pg_temp.lm_text(s.source::text) collate "C") as win,
             case when pg_temp.lm_text(s.source::text) = '' then 'internal' else 'code' end as space,
             pg_temp.lm_text(s.product_comax_id::text) as pkey,
             pg_temp.lm_text(s.product_name::text) as pname,
             pg_temp.lm_num(s.qty::text) as qty,
             pg_temp.lm_num(s.total_amount::text) as rev
      from legacy_archive.item_daily_sales s
    ) x
    left join pg_temp.lm_stores si on x.space = 'internal' and si.comax_store_id = x.wh
    left join pg_temp.lm_stores sc on x.space = 'code' and sc.comax_code = x.wh
  ) y;
  analyze pg_temp.lm_checked;

  perform pg_temp.lm_resolve_products();

  -- מוצר שחסר לשורת מכירה תקינה. השם: מהשורה האחרונה במכירות (באותו תאריך: השורה המאוחרת בטבלה).
  insert into pg_temp.lm_wanted (space, pkey, pint, first_seq, name)
  select c.space, c.pkey, min(c.pint), min(c.seq),
         coalesce((array_agg(c.pname order by c.d collate "C" desc, c.seq desc) filter (where c.pname <> ''))[1], '')
  from pg_temp.lm_checked c
  join pg_temp.lm_resolved r on r.seq = c.seq
  where r.pstatus = 'missing'
  group by c.space, c.pkey;

  -- אם אין שם בשורות המכירה: השם מ-products הישנה (השורה הראשונה עם אותו מזהה), ואחריו המזהה עצמו.
  update pg_temp.lm_wanted w
  set name = coalesce(x.legacy_name, w.pkey)
  from (
    select w2.space, w2.pkey, ln.name as legacy_name
    from pg_temp.lm_wanted w2
    left join (
      select distinct on (l.key) l.key, l.name
      from (select pg_temp.lm_text(p.comax_id::text) as key, pg_temp.lm_text(p.name::text) as name,
                   row_number() over (order by p.id, p.ctid) as rn
            from legacy_archive.products p) l
      where l.key <> '' and l.name <> ''
      order by l.key, l.rn
    ) ln on ln.key = w2.pkey
    where w2.name = ''
  ) x
  where w.space = x.space and w.pkey = x.pkey;

  -- סיווג שורות products הישנה (לדוח בלבד), מול המוצרים כפי שהיו בתחילת השלב.
  select jsonb_build_object(
           'legacy_rows', coalesce(sum(g.n), 0),
           'classification', jsonb_build_object(
             'matched_by_code', coalesce(sum(g.n) filter (where g.class = 'matched_by_code'), 0),
             'matched_by_internal_id', coalesce(sum(g.n) filter (where g.class = 'matched_by_internal_id'), 0),
             'created_from_sales', coalesce(sum(g.n) filter (where g.class = 'created_from_sales'), 0)),
           'skipped', coalesce(sum(g.n) filter (where left(g.class, 8) = 'product_'), 0),
           'skipped_by_reason', coalesce(jsonb_object_agg(g.class, g.n) filter (where left(g.class, 8) = 'product_'), '{}'::jsonb))
  into v_products
  from (
    select j.class, count(*) as n
    from (
      select case
               when l.key = '' then 'product_no_code'
               when ci.n_comax = 1 or (ci.n_comax = 0 and ci.legacy_id is not null) then 'matched_by_code'
               when ci.n_comax > 1 then 'product_ambiguous_code'
               when l.key_int is not null
                    and exists (select 1 from pg_temp.lm_products p where p.comax_item_id = l.key_int) then 'matched_by_internal_id'
               when exists (select 1 from pg_temp.lm_wanted w where w.pkey = l.key) then 'created_from_sales'
               else 'product_no_sales_unknown_space'
             end as class
      from (
        select t.key, case when t.key ~ '^[0-9]{1,9}$' then t.key::integer end as key_int
        from (select pg_temp.lm_text(x.comax_id::text) as key from legacy_archive.products x) t
      ) l
      left join pg_temp.lm_code_index ci on ci.code = l.key
    ) j
    group by j.class
  ) g;

  select count(*) into v_planned from pg_temp.lm_wanted;
  v_written := v_planned;
  if p_apply then
    insert into core.products (comax_item_id, item_code, name)
    select case when w.space = 'internal' then w.pint end, case when w.space = 'code' then w.pkey end, w.name
    from pg_temp.lm_wanted w
    order by w.first_seq
    on conflict do nothing;
    get diagnostics v_written = row_count;
    delete from pg_temp.lm_products where true;
    insert into pg_temp.lm_products (id, comax_item_id, item_code)
    select p.id, p.comax_item_id, p.item_code from core.products p;
  else
    insert into pg_temp.lm_products (id, comax_item_id, item_code)
    select (-row_number() over (order by w.first_seq))::integer,
           case when w.space = 'internal' then w.pint end, case when w.space = 'code' then w.pkey end
    from (select x.*, row_number() over (partition by x.space, x.pint order by x.first_seq) as k from pg_temp.lm_wanted x) w
    where w.space = 'code' or w.k = 1;
  end if;
  analyze pg_temp.lm_products;

  v_products := v_products || jsonb_build_object(
    'to_write', v_written,
    'by_item_code', (select count(*) from pg_temp.lm_wanted w where w.space = 'code'),
    'by_internal_id', (select count(*) from pg_temp.lm_wanted w where w.space = 'internal'));

  -- ═════════ שלב sales: item_daily_sales → core.sales_daily, origin = 'legacy' (planSales) ═════════
  perform pg_temp.lm_resolve_products();

  -- יום שכבר יש בו שורות שאינן 'legacy' שייך לצינור. אותו מפתח בשורת SFTP ובשורת komax: נשארת ה-SFTP
  -- (מאז הכלל של מקור אחד ליום זה לא קורה בפועל: ביום אחד יש מקור אחד; הכלל נשאר כרשת ביטחון).
  insert into pg_temp.lm_final (seq, d, mon, src, space, store_id, product_id, q, r, passed, reason)
  select b.seq, b.d, b.mon, b.src, b.space, b.store_id, b.product_id, b.q, b.r, b.reason is null,
         case
           when b.reason is null and b.space = 'code'
                and bool_or(b.space = 'internal') over (partition by b.reason is null, b.d, b.store_id, b.product_id)
             then 'superseded_by_sftp_row'
           else b.reason
         end
  from (
    select c.seq, c.d, c.mon, c.src, c.space, c.store_id, c.q, c.r,
           case when c.reason is null and pd.d is null and rs.pstatus = 'ok' then rs.product_id end as product_id,
           coalesce(c.reason,
                    case
                      when pd.d is not null then 'day_owned_by_pipeline'
                      when rs.pstatus = 'ok' then null
                      when rs.pstatus = 'missing' then 'product_missing'
                      else rs.pstatus
                    end) as reason
    from pg_temp.lm_checked c
    left join pg_temp.lm_resolved rs on rs.seq = c.seq
    left join (select distinct s.sale_date::text as d from core.sales_daily s where s.origin <> 'legacy') pd on pd.d = c.d
  ) b;
  analyze pg_temp.lm_final;

  insert into pg_temp.lm_sales_plan (sale_date, store_id, product_id, qty, revenue)
  select g.d::date, g.store_id, g.product_id,
         pg_temp.lm_round(g.qty, 1000)::numeric(14,3), pg_temp.lm_round(g.revenue, 100)::numeric(14,2)
  from (
    select f.d, f.store_id, f.product_id, sum(f.q order by f.seq) as qty, sum(f.r order by f.seq) as revenue
    from pg_temp.lm_final f
    where f.reason is null
    group by f.d, f.store_id, f.product_id
  ) g;
  analyze pg_temp.lm_sales_plan;

  select count(*) into v_total from pg_temp.lm_sales_plan;
  v_inserted := null;
  v_updated := null;
  v_deleted := null;
  if p_apply then
    select count(*)::text || '|' || coalesce(sum(s.revenue), 0)::text || '|' || coalesce(max(s.updated_at)::text, '')
    into v_fp_before from core.sales_daily s where s.origin <> 'legacy';

    delete from core.sales_daily s
    where s.origin = 'legacy'
      and not exists (select 1 from pg_temp.lm_sales_plan p
                      where p.sale_date = s.sale_date and p.store_id = s.store_id and p.product_id = s.product_id);
    get diagnostics v_deleted = row_count;

    update core.sales_daily s
    set qty = p.qty, revenue = p.revenue, cost = null, cost_kind = null, ingest_run_id = null, updated_at = now()
    from pg_temp.lm_sales_plan p
    where p.sale_date = s.sale_date and p.store_id = s.store_id and p.product_id = s.product_id
      and s.origin = 'legacy'
      and (s.qty, s.revenue, s.cost) is distinct from (p.qty, p.revenue, null::numeric);
    get diagnostics v_updated = row_count;

    insert into core.sales_daily (sale_date, store_id, product_id, qty, revenue, origin)
    select p.sale_date, p.store_id, p.product_id, p.qty, p.revenue, 'legacy'
    from pg_temp.lm_sales_plan p
    where not exists (select 1 from core.sales_daily s
                      where s.sale_date = p.sale_date and s.store_id = p.store_id and s.product_id = p.product_id);
    get diagnostics v_inserted = row_count;

    select count(*)::text || '|' || coalesce(sum(s.revenue), 0)::text || '|' || coalesce(max(s.updated_at)::text, '')
    into v_fp_after from core.sales_daily s where s.origin <> 'legacy';
    if v_fp_after is distinct from v_fp_before then
      raise exception 'שורות שאינן ''legacy'' ב-core.sales_daily השתנו במהלך השלב. הכול בוטל ולא נכתב דבר.';
    end if;

    -- הדוח נבנה ממה שנמצא עכשיו במסד, ולא מהתוכנית.
    insert into pg_temp.lm_new_sales (d, store_id, n, qty, revenue)
    select s.sale_date::text, s.store_id, count(*), sum(s.qty), sum(s.revenue)
    from core.sales_daily s where s.origin = 'legacy' group by 1, 2;
    select coalesce(sum(n.n), 0) into v_total from pg_temp.lm_new_sales n;
  else
    insert into pg_temp.lm_new_sales (d, store_id, n, qty, revenue)
    select p.sale_date::text, p.store_id, count(*), sum(p.qty), sum(p.revenue)
    from pg_temp.lm_sales_plan p group by 1, 2;
  end if;

  -- לפי חודש: המסד הישן (כפי שהוא עצמו מסכם) מול החדש, ומה מתוך ההפרש דולג (salesMonthlyTable).
  select coalesce(jsonb_agg(jsonb_build_object(
             'month', m.mon,
             'legacy', jsonb_build_object('rows', m.l_rows, 'qty', pg_temp.lm_out(m.l_qty, 1000), 'revenue', pg_temp.lm_out(m.l_rev, 100)),
             'new', jsonb_build_object('rows', m.n_rows, 'qty', pg_temp.lm_out(m.n_qty, 1000), 'revenue', pg_temp.lm_out(m.n_rev, 100)),
             'diff', jsonb_build_object('rows', m.l_rows - m.n_rows, 'qty', pg_temp.lm_out(m.l_qty - m.n_qty, 1000),
                                        'revenue', pg_temp.lm_out(m.l_rev - m.n_rev, 100)),
             'skipped', jsonb_build_object('rows', m.s_rows, 'qty', pg_temp.lm_out(m.s_qty, 1000), 'revenue', pg_temp.lm_out(m.s_rev, 100)),
             'unexplained_revenue', pg_temp.lm_out(m.l_rev - m.n_rev - m.s_rev, 100),
             'flag', m.flag) order by m.mon collate "C"), '[]'::jsonb),
         count(*) filter (where m.flag <> ''),
         count(*) filter (where m.flag = 'unexplained')
  into v_monthly, v_flagged, v_unexplained
  from (
    select a.*,
           case
             when pg_temp.lm_exceeds(a.l_rev - a.n_rev - a.s_rev, a.l_rows, 0.01)
                  or pg_temp.lm_exceeds(a.l_qty - a.n_qty - a.s_qty, a.l_rows, 0.001) then 'unexplained'
             when pg_temp.lm_exceeds(a.l_rev - a.n_rev, a.l_rows, 0.01)
                  or pg_temp.lm_exceeds(a.l_qty - a.n_qty, a.l_rows, 0.001) then 'skips'
             else ''
           end as flag
    from (
      select u.mon,
             coalesce(sum(u.l_rows), 0)::bigint as l_rows, coalesce(sum(u.l_qty), 0) as l_qty, coalesce(sum(u.l_rev), 0) as l_rev,
             coalesce(sum(u.n_rows), 0)::bigint as n_rows, coalesce(sum(u.n_qty), 0) as n_qty, coalesce(sum(u.n_rev), 0) as n_rev,
             coalesce(sum(u.s_rows), 0)::bigint as s_rows, coalesce(sum(u.s_qty), 0) as s_qty, coalesce(sum(u.s_rev), 0) as s_rev
      from (
        select coalesce(to_char(s.sale_date, 'YYYY-MM'), '(בלי תאריך)') as mon,
               count(*) as l_rows, coalesce(sum(s.qty), 0)::double precision as l_qty,
               coalesce(sum(s.total_amount), 0)::double precision as l_rev,
               null::bigint as n_rows, null::double precision as n_qty, null::double precision as n_rev,
               null::bigint as s_rows, null::double precision as s_qty, null::double precision as s_rev
        from legacy_archive.item_daily_sales s group by 1
        union all
        select substr(n.d, 1, 7), null, null, null, sum(n.n), sum(n.qty)::double precision, sum(n.revenue)::double precision,
               null, null, null
        from pg_temp.lm_new_sales n group by 1
        union all
        select f.mon, null, null, null, null, null, null, count(*), sum(f.q order by f.seq), sum(f.r order by f.seq)
        from pg_temp.lm_final f where f.reason is not null group by 1
      ) u
      where u.l_rows is not null or u.n_rows is not null
         or u.mon in (select coalesce(to_char(s.sale_date, 'YYYY-MM'), '(בלי תאריך)') from legacy_archive.item_daily_sales s
                      union all select substr(n.d, 1, 7) from pg_temp.lm_new_sales n)
      group by u.mon
    ) a
  ) m;

  -- לפי מחסן, 12 החודשים האחרונים שיש בהם נתונים (salesStoreTable), מסוכם לשורה אחת למחסן.
  select coalesce(jsonb_agg(jsonb_build_object(
             'store', t.store,
             'legacy', jsonb_build_object('qty', pg_temp.lm_out(t.l_qty, 1000), 'revenue', pg_temp.lm_out(t.l_rev, 100)),
             'new', jsonb_build_object('qty', pg_temp.lm_out(t.n_qty, 1000), 'revenue', pg_temp.lm_out(t.n_rev, 100)),
             'diff', jsonb_build_object('qty', pg_temp.lm_out(t.l_qty - t.n_qty, 1000), 'revenue', pg_temp.lm_out(t.l_rev - t.n_rev, 100)),
             'months_with_diff', t.flagged) order by t.store collate "C", t.store_id), '[]'::jsonb),
         coalesce(sum(t.flagged), 0)
  into v_by_store, v_store_flag
  from (
    select k.store_id,
           case when k.store_id is null then '(מחסן לא מזוהה)'
                else coalesce((select st.name from pg_temp.lm_stores st where st.id = k.store_id), 'מחסן ' || k.store_id::text) end as store,
           sum(k.l_qty) as l_qty, sum(k.l_rev) as l_rev, sum(k.n_qty) as n_qty, sum(k.n_rev) as n_rev,
           count(*) filter (where pg_temp.lm_exceeds(k.l_rev - k.n_rev, k.l_rows, 0.01)
                               or pg_temp.lm_exceeds(k.l_qty - k.n_qty, k.l_rows, 0.001)) as flagged
    from (
      select u.store_id, u.mon,
             coalesce(sum(u.l_rows), 0)::bigint as l_rows, coalesce(sum(u.l_qty), 0) as l_qty, coalesce(sum(u.l_rev), 0) as l_rev,
             coalesce(sum(u.n_qty), 0) as n_qty, coalesce(sum(u.n_rev), 0) as n_rev
      from (
        select c.store_id, c.mon, count(*) as l_rows, sum(c.q order by c.seq) as l_qty, sum(c.r order by c.seq) as l_rev,
               null::double precision as n_qty, null::double precision as n_rev
        from pg_temp.lm_checked c group by 1, 2
        union all
        select n.store_id, substr(n.d, 1, 7), null, null, null, sum(n.qty)::double precision, sum(n.revenue)::double precision
        from pg_temp.lm_new_sales n group by 1, 2
      ) u
      group by u.store_id, u.mon
    ) k
    where k.mon in (select x.mon
                    from (select c.mon from pg_temp.lm_checked c
                          union select substr(n.d, 1, 7) from pg_temp.lm_new_sales n) x
                    where x.mon ~ '^[0-9]{4}-[0-9]{2}$' and x.mon >= '2015-01' collate "C"
                    order by x.mon collate "C" desc limit 12)
    group by k.store_id
  ) t;

  select jsonb_build_object(
           'legacy_rows', (select count(*) from pg_temp.lm_final),
           'source_rows_migrated', (select count(*) from pg_temp.lm_final f where f.reason is null),
           'source_rows_skipped', (select count(*) from pg_temp.lm_final f where f.reason is not null),
           'merged_rows', (select count(*) from pg_temp.lm_final f where f.reason is null) - (select count(*) from pg_temp.lm_sales_plan),
           'to_write', v_total,
           'changes', jsonb_build_object('inserted', v_inserted, 'updated', v_updated, 'deleted', v_deleted),
           'skipped_by_reason', coalesce((select jsonb_object_agg(g.reason, g.n)
                                          from (select f.reason, count(*) as n from pg_temp.lm_final f
                                                where f.reason is not null group by f.reason) g), '{}'::jsonb),
           'skipped_amounts_by_reason', coalesce((select jsonb_object_agg(g.reason, jsonb_build_object(
                                                           'qty', pg_temp.lm_out(g.qty, 1000), 'revenue', pg_temp.lm_out(g.revenue, 100)))
                                                  from (select f.reason, sum(f.q order by f.seq) as qty, sum(f.r order by f.seq) as revenue
                                                        from pg_temp.lm_final f where f.reason is not null group by f.reason) g), '{}'::jsonb),
           'overlap_days', (select count(*) from (select f.d from pg_temp.lm_final f where f.passed group by f.d
                                                   having bool_or(f.space = 'internal') and bool_or(f.space = 'code')) o),
           'months_flagged', v_flagged,
           'months_unexplained', v_unexplained,
           'store_months_with_diff', v_store_flag,
           'monthly', v_monthly,
           'by_source', coalesce((select jsonb_agg(jsonb_build_object('source', g.source, 'rows', g.n, 'migrated', g.migrated, 'skipped', g.skipped)
                                                    order by g.source collate "C")
                                  from (select case when f.src = '' then '(ריק: SFTP)' else f.src end as source, count(*) as n,
                                               count(*) filter (where f.reason is null) as migrated,
                                               count(*) filter (where f.reason is not null) as skipped
                                        from pg_temp.lm_final f group by 1) g), '[]'::jsonb),
           'by_store_last_12_months', v_by_store)
  into v_sales;

  -- ═════════ שלב reported: daily_sales → core.sales_day_reported, origin = 'legacy' (planReported) ═════════
  insert into pg_temp.lm_reported_src (seq, d, src, rev, profit, qty, reason)
  select x.seq, x.d, x.src, x.rev, x.profit, x.qty,
         case
           when not pg_temp.lm_is_date(x.d) then 'date_out_of_range'
           when x.rev is null or abs(x.rev) >= 1e12 then 'bad_number'
           when exists (select 1 from core.sales_day_reported t where t.origin <> 'legacy' and t.sale_date::text = x.d)
             then 'day_has_comax_report'
         end
  from (
    select row_number() over (order by s.sale_date, s.ctid) as seq,
           s.sale_date::text as d,
           pg_temp.lm_text(s.source::text) as src,
           pg_temp.lm_num(s.total_revenue::text) as rev,
           pg_temp.lm_num(s.total_profit::text) as profit,
           pg_temp.lm_num(s.qty::text) as qty
    from legacy_archive.daily_sales s
  ) x;

  -- תוספת לדוח של שלב sales (7.1 סעיף 5), לעיון בלבד: ימים עם יותר ממקור אחד; לכל מקור בכמה ימים
  -- עבר ובכמה נדחה; והמחזור שעבר לכל חודש מול סכום daily_sales הישן (monthlyVsReported).
  v_sales := v_sales || jsonb_build_object(
    'days_multi_source', (select count(*) from (select c.d from pg_temp.lm_checked c
                                                where c.reason is distinct from 'date_out_of_range'
                                                group by c.d having count(distinct c.src) > 1) m),
    'source_days', coalesce((select jsonb_agg(jsonb_build_object('source', case when g.src = '' then '(ריק: SFTP)' else g.src end,
                                                                  'days_won', g.won, 'days_lost', g.lost)
                                              order by pg_temp.lm_source_rank(g.src), g.src collate "C")
                             from (select t.src, count(*) filter (where not t.lost) as won, count(*) filter (where t.lost) as lost
                                   from (select c.d, c.src, bool_and(c.reason is not distinct from 'superseded_by_better_source') as lost
                                         from pg_temp.lm_checked c
                                         where c.reason is distinct from 'date_out_of_range'
                                         group by c.d, c.src) t
                                   group by t.src) g), '[]'::jsonb),
    'monthly_vs_reported', coalesce((select jsonb_agg(jsonb_build_object(
                                               'month', w.mon, 'new_revenue', w.n_rev::numeric, 'reported_revenue', w.rep::numeric,
                                               'diff', pg_temp.lm_round(w.n_rev - w.rep, 100)::numeric,
                                               'diff_pct', case when w.rep <> 0
                                                             then pg_temp.lm_round(pg_temp.lm_round(w.n_rev - w.rep, 100) / w.rep * 100, 100)::numeric end)
                                             order by w.mon collate "C")
                                     from (select u.mon, pg_temp.lm_round(coalesce(sum(u.n_rev), 0), 100) as n_rev,
                                                  pg_temp.lm_round(sum(u.rep), 100) as rep
                                           from (select substr(n.d, 1, 7) as mon, sum(n.revenue)::double precision as n_rev,
                                                        null::double precision as rep
                                                 from pg_temp.lm_new_sales n group by 1
                                                 union all
                                                 select substr(x.d, 1, 7), null, sum(x.rev order by x.seq)
                                                 from pg_temp.lm_reported_src x
                                                 where pg_temp.lm_is_date(x.d) and x.rev is not null group by 1) u
                                           group by u.mon) w), '[]'::jsonb));

  -- שורה שמקורה SFTP (source מתחיל ב-"sftp:") עוברת בלי רווח; כל שורה אחרת עם הרווח שלה.
  insert into pg_temp.lm_reported_plan (sale_date, revenue, profit, qty, source_ref)
  select x.d::date,
         pg_temp.lm_round(x.rev, 100)::numeric(14,2),
         case when left(x.src, 5) = 'sftp:' then null else pg_temp.lm_round(x.profit, 100)::numeric(14,2) end,
         pg_temp.lm_round(x.qty, 1000)::numeric(14,3),
         nullif(x.src, '')
  from pg_temp.lm_reported_src x
  where x.reason is null
  order by x.seq;

  select count(*) into v_total from pg_temp.lm_reported_plan;
  v_inserted := null;
  v_updated := null;
  v_deleted := null;
  if p_apply then
    select count(*)::text || '|' || coalesce(sum(r.revenue), 0)::text || '|' || coalesce(max(r.updated_at)::text, '')
    into v_fp_before from core.sales_day_reported r where r.origin <> 'legacy';

    delete from core.sales_day_reported r
    where r.origin = 'legacy' and not exists (select 1 from pg_temp.lm_reported_plan p where p.sale_date = r.sale_date);
    get diagnostics v_deleted = row_count;

    update core.sales_day_reported r
    set revenue = p.revenue, profit = p.profit, qty = p.qty, source_ref = p.source_ref, updated_at = now()
    from pg_temp.lm_reported_plan p
    where p.sale_date = r.sale_date and r.origin = 'legacy'
      and (r.revenue, r.profit, r.qty, r.source_ref) is distinct from (p.revenue, p.profit, p.qty, p.source_ref);
    get diagnostics v_updated = row_count;

    insert into core.sales_day_reported (sale_date, revenue, profit, qty, origin, source_ref)
    select p.sale_date, p.revenue, p.profit, p.qty, 'legacy', p.source_ref
    from pg_temp.lm_reported_plan p
    where not exists (select 1 from core.sales_day_reported r where r.sale_date = p.sale_date);
    get diagnostics v_inserted = row_count;

    select count(*)::text || '|' || coalesce(sum(r.revenue), 0)::text || '|' || coalesce(max(r.updated_at)::text, '')
    into v_fp_after from core.sales_day_reported r where r.origin <> 'legacy';
    if v_fp_after is distinct from v_fp_before then
      raise exception 'שורות שאינן ''legacy'' ב-core.sales_day_reported השתנו במהלך השלב. הכול בוטל ולא נכתב דבר.';
    end if;
    select count(*) into v_total from core.sales_day_reported r where r.origin = 'legacy';
  end if;

  select jsonb_build_object(
           'legacy_rows', (select count(*) from pg_temp.lm_reported_src),
           'to_write', v_total,
           'changes', jsonb_build_object('inserted', v_inserted, 'updated', v_updated, 'deleted', v_deleted),
           'with_profit', (select count(*) from pg_temp.lm_reported_plan p where p.profit is not null),
           'without_profit', (select count(*) from pg_temp.lm_reported_plan p where p.profit is null),
           'skipped', (select count(*) from pg_temp.lm_reported_src x where x.reason is not null),
           'skipped_by_reason', coalesce((select jsonb_object_agg(g.reason, g.n)
                                          from (select x.reason, count(*) as n from pg_temp.lm_reported_src x
                                                where x.reason is not null group by x.reason) g), '{}'::jsonb),
           'legacy_revenue', (select pg_temp.lm_out(coalesce(sum(coalesce(d.total_revenue::text::numeric, 0)), 0)::double precision, 100)
                              from legacy_archive.daily_sales d),
           'new_revenue', case when p_apply
                               then (select coalesce(sum(r.revenue), 0) from core.sales_day_reported r where r.origin = 'legacy')
                               else (select coalesce(sum(p.revenue), 0) from pg_temp.lm_reported_plan p) end)
  into v_reported;

  -- התאריך שממנו צריך לרענן את mart: המוקדם ביותר שההעברה נגעה בו, לפני הריצה או אחריה.
  if p_apply then
    select least((select min(s.sale_date) from core.sales_daily s where s.origin = 'legacy'),
                 (select min(r.sale_date) from core.sales_day_reported r where r.origin = 'legacy'))
    into v_since_after;
  end if;

  return jsonb_build_object(
    'mode', case when p_apply then 'apply' else 'dry-run' end,
    'refresh_since', least(v_since_before, v_since_after),
    'stages', jsonb_build_object('stores', v_stores, 'employees', v_employees, 'products', v_products,
                                 'sales', v_sales, 'reported', v_reported));
end;
$lm$;

-- ═════════════════════════ RUN ═════════════════════════
begin;
set local statement_timeout = '15min';
select set_config('legacy_migration.report', pg_temp.lm_migrate_round1(true)::text, false) is not null as done;
commit;

drop table if exists pg_temp.lm_stores, pg_temp.lm_products, pg_temp.lm_code_index, pg_temp.lm_store_plan,
  pg_temp.lm_agent_plan, pg_temp.lm_checked, pg_temp.lm_resolved, pg_temp.lm_wanted, pg_temp.lm_final,
  pg_temp.lm_sales_plan, pg_temp.lm_new_sales, pg_temp.lm_reported_src, pg_temp.lm_reported_plan;

select current_setting('legacy_migration.report')::jsonb as report;
