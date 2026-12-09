-- 0020 · ingest: ממשק הכתיבה של הצינור הלילי
--
-- הבעיה: raw ו-core אינם חשופים ל-API (בכוונה; קובץ 0001), ולכן הצינור, שרץ
-- ב-Vercel ומדבר עם המסד דרך supabase-js, לא יכול לכתוב אליהם ישירות.
--
-- ההחלטה: לא חושפים את raw ואת core. במקומם סכמה חשופה ייעודית, ingest, שיש בה
-- רק פונקציות ואין בה אף טבלה. כל פונקציה היא פעולה שלמה בטרנזקציה אחת, ורק
-- תפקיד השירות רשאי להריץ אותה. למה סכמה נפרדת ולא app: ב-app יושבות הפונקציות
-- שמשתמשים מריצים, ורשימת ההרשאות שלהן נבדקת מול טבלת התפקידים. כאן הכלל אחד
-- ופשוט לביקורת: שום דבר בסכמה הזו אינו נגיש ל-anon או ל-authenticated, כולל בעלים.
--
-- חשיפה: supabase/config.toml ([api].schemas), ובפרויקט המתארח
-- Settings → API → Exposed schemas. בלי זה כל קריאה תיכשל ב-PGRST106.
--
-- כל הפונקציות SECURITY DEFINER עם search_path ריק ושמות מלאים. הקלט נבדק בתוך
-- הפונקציה בכל מקום שבו קלט שגוי מזיק: התאריך של יום שמוחלף, סוג הקובץ, ריצה
-- שאינה פעילה. אצוות עוברות כ-jsonb, כי קובץ יכול להכיל עשרות אלפי שורות.
--
-- הצד השני של החוזה: src/ingest/db/supabase.ts. שמות הפרמטרים והמפתחות ב-jsonb
-- חייבים להתאים בין שני הקבצים.

create schema if not exists ingest;
revoke all on schema ingest from public, anon, authenticated;
grant usage on schema ingest to service_role;

comment on schema ingest is 'ממשק הכתיבה של הצינור הלילי. פונקציות בלבד, לתפקיד השירות בלבד. אין כאן טבלאות.';

-- ═════════════════════════ ריצות ═════════════════════════

-- פותחת ריצה. באותה טרנזקציה: ריצה שנשארה "רצה" יותר מ-p_stale_minutes נסגרת
-- כנכשלת (ריצה שנקטעה), ואם יש ריצה פעילה אחרת מוחזר NULL ולא נפתחת ריצה.
-- המנעול מבטיח ששתי קריאות בו זמנית לא יפתחו שתיהן ריצה.
create function ingest.start_run(
  p_trigger       text,
  p_from          date,
  p_to            date,
  p_stale_minutes integer
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id bigint;
begin
  if p_trigger is null or p_trigger not in ('cron', 'manual', 'backfill') then
    raise exception 'ingest.start_run: unknown trigger %', coalesce(p_trigger, 'NULL');
  end if;
  if p_from is null or p_to is null or p_to < p_from
     or p_from < date '2015-01-01' or p_to > app.today() + 1 then
    raise exception 'ingest.start_run: invalid date range % .. %', p_from, p_to;
  end if;
  -- סף נמוך מדי היה סוגר ריצה שעדיין עובדת.
  if p_stale_minutes is null or p_stale_minutes < 5 then
    raise exception 'ingest.start_run: p_stale_minutes must be at least 5';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(742611092020);

  update raw.ingest_runs r
  set status = 'failed',
      finished_at = now(),
      error_message = 'הריצה נקטעה לפני שהסתיימה'
  where r.status = 'running'
    and r.started_at < now() - make_interval(mins => p_stale_minutes);

  if exists (select 1 from raw.ingest_runs r where r.status = 'running') then
    return null;
  end if;

  insert into raw.ingest_runs (trigger_source, business_date_from, business_date_to)
  values (p_trigger, p_from, p_to)
  returning id into v_id;
  return v_id;
end;
$$;

-- סוגרת ריצה ורושמת את התוצאה שלה.
create function ingest.finish_run(
  p_run_id         bigint,
  p_status         text,
  p_files_expected integer,
  p_files_pulled   integer,
  p_rows_raw       integer,
  p_rows_core      integer,
  p_rows_failed    integer,
  p_failed_step    text,
  p_error_message  text,
  p_steps          jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_status is null or p_status not in ('success', 'partial', 'failed') then
    raise exception 'ingest.finish_run: invalid status %', coalesce(p_status, 'NULL');
  end if;
  if p_failed_step is not null and p_failed_step not in ('pull', 'raw', 'core', 'mart') then
    raise exception 'ingest.finish_run: invalid failed step %', p_failed_step;
  end if;
  if p_steps is not null and jsonb_typeof(p_steps) <> 'array' then
    raise exception 'ingest.finish_run: p_steps must be a json array';
  end if;

  update raw.ingest_runs r
  set status         = p_status,
      finished_at    = now(),
      files_expected = coalesce(p_files_expected, 0),
      files_pulled   = coalesce(p_files_pulled, 0),
      rows_raw       = coalesce(p_rows_raw, 0),
      rows_core      = coalesce(p_rows_core, 0),
      rows_failed    = coalesce(p_rows_failed, 0),
      failed_step    = p_failed_step,
      error_message  = p_error_message,
      steps          = coalesce(p_steps, '[]'::jsonb)
  where r.id = p_run_id;
  if not found then
    raise exception 'ingest.finish_run: run % not found', p_run_id;
  end if;
end;
$$;

-- ═════════════════════════ raw: נחיתת קבצים ═════════════════════════

-- הקבצים שכבר נחתו מתאריך נתון והלאה. מוחזר כ-jsonb אחד, כדי שמגבלת 1,000
-- השורות של ה-API לא תחתוך את הרשימה.
create function ingest.landed_files(p_from date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'kind', f.kind,
           'business_date', f.business_date,
           'sha256', f.sha256,
           'size_bytes', f.size_bytes,
           'parse_status', f.parse_status,
           'rows_failed', f.rows_failed) order by f.id), '[]'::jsonb)
  from raw.files f
  where f.business_date >= p_from
$$;

-- פותחת קובץ לנחיתה (raw.begin_file: מחליפה קובץ קודם מאותו סוג ותאריך, ומדלגת
-- על קובץ אב שתוכנו לא השתנה). מחזירה {file_id, store_lines}.
create function ingest.begin_file(
  p_run_id        bigint,
  p_kind          text,
  p_file_name     text,
  p_business_date date,
  p_sha256        text,
  p_size_bytes    bigint
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_enabled boolean;
  v_file    record;
begin
  if not exists (select 1 from raw.ingest_runs r where r.id = p_run_id and r.status = 'running') then
    raise exception 'ingest.begin_file: run % is not running', coalesce(p_run_id::text, 'NULL');
  end if;
  -- סוג הקובץ חייב להיות במרשם ומופעל. קובץ חסום (מידע אישי) לא נוחת לעולם.
  select k.is_enabled into v_enabled from raw.file_kinds k where k.kind = p_kind;
  if v_enabled is null then
    raise exception 'ingest.begin_file: unknown file kind %', coalesce(p_kind, 'NULL');
  end if;
  if not v_enabled then
    raise exception 'ingest.begin_file: file kind % is disabled and must not be landed', p_kind;
  end if;
  -- קובץ חדש מוחק את הקובץ הקודם של אותו תאריך, ולכן התאריך נבדק.
  if p_business_date is null
     or p_business_date < date '2015-01-01' or p_business_date > app.today() + 1 then
    raise exception 'ingest.begin_file: invalid business date %', coalesce(p_business_date::text, 'NULL');
  end if;
  if p_file_name is null or btrim(p_file_name) = '' then
    raise exception 'ingest.begin_file: file name is required';
  end if;

  select b.file_id, b.store_lines into v_file
  from raw.begin_file(p_run_id, p_kind, p_file_name, p_business_date, p_sha256, p_size_bytes) b;
  return jsonb_build_object('file_id', v_file.file_id, 'store_lines', v_file.store_lines);
end;
$$;

-- מוסיפה אצוות שורות לקובץ פתוח. p_lines: [{"line_no": 1, "fields": ["..", ".."]}].
-- הקובץ חייב להיות של ריצה פעילה, כך שאי אפשר להוסיף שורות לקובץ שכבר נסגר.
create function ingest.add_file_lines(p_file_id bigint, p_lines jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rows integer;
begin
  if not exists (select 1 from raw.files f join raw.ingest_runs r on r.id = f.run_id
                 where f.id = p_file_id and r.status = 'running') then
    raise exception 'ingest.add_file_lines: file % does not belong to a running run', coalesce(p_file_id::text, 'NULL');
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    raise exception 'ingest.add_file_lines: p_lines must be a json array';
  end if;

  insert into raw.file_lines (file_id, line_no, fields)
  select p_file_id, l.line_no, coalesce(l.fields, '{}'::text[])
  from jsonb_to_recordset(p_lines) as l(line_no integer, fields text[]);
  get diagnostics v_rows = row_count;
  return v_rows;
end;
$$;

-- רושמת בעיות פענוח של קובץ. p_issues: [{"line_no": 7, "reason": ".."}]; line_no יכול להיות ריק.
create function ingest.add_parse_errors(p_file_id bigint, p_issues jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rows integer;
begin
  if not exists (select 1 from raw.files f join raw.ingest_runs r on r.id = f.run_id
                 where f.id = p_file_id and r.status = 'running') then
    raise exception 'ingest.add_parse_errors: file % does not belong to a running run', coalesce(p_file_id::text, 'NULL');
  end if;
  if p_issues is null or jsonb_typeof(p_issues) <> 'array' then
    raise exception 'ingest.add_parse_errors: p_issues must be a json array';
  end if;

  insert into raw.parse_errors (file_id, line_no, reason)
  select p_file_id, i.line_no, i.reason
  from jsonb_to_recordset(p_issues) as i(line_no integer, reason text);
  get diagnostics v_rows = row_count;
  return v_rows;
end;
$$;

-- סוגרת קובץ: כמה שורות היו בו ומה עלה בפענוח.
create function ingest.finish_file(
  p_file_id       bigint,
  p_line_count    integer,
  p_parse_status  text,
  p_rows_parsed   integer,
  p_rows_failed   integer,
  p_error_message text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_parse_status is null or p_parse_status not in ('landed', 'parsed', 'failed', 'skipped') then
    raise exception 'ingest.finish_file: invalid parse status %', coalesce(p_parse_status, 'NULL');
  end if;
  if not exists (select 1 from raw.files f join raw.ingest_runs r on r.id = f.run_id
                 where f.id = p_file_id and r.status = 'running') then
    raise exception 'ingest.finish_file: file % does not belong to a running run', coalesce(p_file_id::text, 'NULL');
  end if;

  update raw.files f
  set line_count    = coalesce(p_line_count, 0),
      parse_status  = p_parse_status,
      rows_parsed   = p_rows_parsed,
      rows_failed   = p_rows_failed,
      error_message = p_error_message
  where f.id = p_file_id;
end;
$$;

-- ═════════════════════════ קריאות למיפוי מזהים ═════════════════════════

-- מה שהצינור צריך כדי לתרגם מזהים של קומקס למזהים שלנו. p_what:
--   stores          [{id, comax_code, comax_store_id}]
--   employees       [{id, comax_agent_id, comax_agent_code}]
--   products        [{id, comax_item_id}]  (רק מוצרים עם מזהה פנימי של קומקס)
--   departments     [comax_id, ...]
--   product_groups  [comax_id, ...]
create function ingest.lookup(p_what text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_out jsonb;
begin
  case p_what
    when 'stores' then
      select jsonb_agg(jsonb_build_object('id', s.id, 'comax_code', s.comax_code,
                                          'comax_store_id', s.comax_store_id) order by s.id)
      into v_out from core.stores s;
    when 'employees' then
      select jsonb_agg(jsonb_build_object('id', e.id, 'comax_agent_id', e.comax_agent_id,
                                          'comax_agent_code', e.comax_agent_code) order by e.id)
      into v_out from core.employees e;
    when 'products' then
      select jsonb_agg(jsonb_build_object('id', p.id, 'comax_item_id', p.comax_item_id) order by p.id)
      into v_out from core.products p where p.comax_item_id is not null;
    when 'departments' then
      select jsonb_agg(d.comax_id order by d.comax_id) into v_out from core.departments d;
    when 'product_groups' then
      select jsonb_agg(g.comax_id order by g.comax_id) into v_out from core.product_groups g;
    else
      raise exception 'ingest.lookup: unknown lookup %', coalesce(p_what, 'NULL');
  end case;
  return coalesce(v_out, '[]'::jsonb);
end;
$$;

-- שורות העלות של המוצרים האלה שבתוקף עד התאריך. p_product_ids: [12, 15, ...].
create function ingest.product_costs(p_product_ids jsonb, p_on date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_out jsonb;
begin
  if p_product_ids is null or jsonb_typeof(p_product_ids) <> 'array' then
    raise exception 'ingest.product_costs: p_product_ids must be a json array';
  end if;
  if p_on is null then
    raise exception 'ingest.product_costs: p_on is required';
  end if;

  select jsonb_agg(jsonb_build_object('product_id', c.product_id, 'cost_kind', c.cost_kind,
                                      'valid_from', c.valid_from, 'unit_cost', c.unit_cost)
                   order by c.product_id, c.cost_kind, c.valid_from)
  into v_out
  from core.product_costs c
  where c.valid_from <= p_on
    and c.product_id in (select i.value::integer from jsonb_array_elements_text(p_product_ids) as i(value));
  return coalesce(v_out, '[]'::jsonb);
end;
$$;

-- ═════════════════════════ core: ישויות אב ═════════════════════════
-- upsert לפי המפתח הטבעי מקומקס. כל פונקציה כותבת רק את העמודות שמגיעות מהקובץ,
-- ולכן מה שבעל המערכת קבע (סיווג מחסן, תפקיד ושיוך של עובד) לא נדרס.

-- p_rows: [{comax_id, name}]
create function ingest.upsert_departments(p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rows integer;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'ingest.upsert_departments: p_rows must be a json array';
  end if;
  insert into core.departments as d (comax_id, name)
  select r.comax_id, r.name
  from jsonb_to_recordset(p_rows) as r(comax_id integer, name text)
  on conflict (comax_id) do update set name = excluded.name, updated_at = now();
  get diagnostics v_rows = row_count;
  return v_rows;
end;
$$;

-- p_rows: [{comax_id, display_code, name}]
create function ingest.upsert_product_groups(p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rows integer;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'ingest.upsert_product_groups: p_rows must be a json array';
  end if;
  insert into core.product_groups as g (comax_id, display_code, name)
  select r.comax_id, r.display_code, r.name
  from jsonb_to_recordset(p_rows) as r(comax_id integer, display_code text, name text)
  on conflict (comax_id) do update
    set display_code = excluded.display_code, name = excluded.name, updated_at = now();
  get diagnostics v_rows = row_count;
  return v_rows;
end;
$$;

-- p_rows: [{comax_item_id, item_code, name, department_id, group_id, is_pseudo}]
-- is_pseudo: true מסמן פריט חשבונאי. שורה בלי הדגל לא מבטלת סימון קיים.
-- p_only_new: מוצר זמני לפריט שנמכר ואינו ב-Prt. מוצר קיים לא משתנה בכלל.
-- מחזירה כמה שורות נכתבו בפועל.
create function ingest.upsert_products(p_rows jsonb, p_only_new boolean)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rows integer;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'ingest.upsert_products: p_rows must be a json array';
  end if;
  if p_only_new is null then
    raise exception 'ingest.upsert_products: p_only_new is required';
  end if;
  -- בלי מזהה פנימי אין מפתח ל-upsert, והשורה הייתה נכנסת כמוצר כפול בכל ריצה.
  if exists (select 1 from jsonb_to_recordset(p_rows) as r(comax_item_id integer)
             where r.comax_item_id is null) then
    raise exception 'ingest.upsert_products: every row needs comax_item_id';
  end if;

  if p_only_new then
    insert into core.products (comax_item_id, item_code, name, department_id, group_id, is_pseudo)
    select r.comax_item_id, r.item_code, r.name, r.department_id, r.group_id, coalesce(r.is_pseudo, false)
    from jsonb_to_recordset(p_rows)
      as r(comax_item_id integer, item_code text, name text, department_id integer, group_id integer, is_pseudo boolean)
    on conflict (comax_item_id) do nothing;
  else
    insert into core.products as p (comax_item_id, item_code, name, department_id, group_id, is_pseudo)
    select r.comax_item_id, r.item_code, r.name, r.department_id, r.group_id, coalesce(r.is_pseudo, false)
    from jsonb_to_recordset(p_rows)
      as r(comax_item_id integer, item_code text, name text, department_id integer, group_id integer, is_pseudo boolean)
    on conflict (comax_item_id) do update
      set item_code     = excluded.item_code,
          name          = excluded.name,
          department_id = excluded.department_id,
          group_id      = excluded.group_id,
          is_pseudo     = p.is_pseudo or excluded.is_pseudo;
  end if;
  get diagnostics v_rows = row_count;
  return v_rows;
end;
$$;

-- p_rows: [{comax_code, comax_store_id, name}]. מחסן חדש נוצר לא מסווג ולא נספר במלאי.
create function ingest.upsert_stores(p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rows integer;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'ingest.upsert_stores: p_rows must be a json array';
  end if;
  insert into core.stores as s (comax_code, comax_store_id, name)
  select r.comax_code, r.comax_store_id, r.name
  from jsonb_to_recordset(p_rows) as r(comax_code integer, comax_store_id integer, name text)
  on conflict (comax_code) do update
    set comax_store_id = excluded.comax_store_id, name = excluded.name;
  get diagnostics v_rows = row_count;
  return v_rows;
end;
$$;

-- p_links:   [{id, comax_agent_id, comax_agent_code}]  עובד קיים: רק מזהי קומקס מתעדכנים.
-- p_inserts: [{comax_agent_id, comax_agent_code, full_name}]  עובד חדש מקומקס.
-- שתי הרשימות בטרנזקציה אחת.
create function ingest.upsert_employees(p_links jsonb, p_inserts jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expected integer;
  v_linked   integer;
  v_inserted integer;
begin
  if p_links is null or jsonb_typeof(p_links) <> 'array'
     or p_inserts is null or jsonb_typeof(p_inserts) <> 'array' then
    raise exception 'ingest.upsert_employees: p_links and p_inserts must be json arrays';
  end if;

  update core.employees e
  set comax_agent_id = l.comax_agent_id, comax_agent_code = l.comax_agent_code
  from jsonb_to_recordset(p_links) as l(id integer, comax_agent_id integer, comax_agent_code text)
  where e.id = l.id;
  get diagnostics v_linked = row_count;
  v_expected := jsonb_array_length(p_links);
  if v_linked <> v_expected then
    raise exception 'ingest.upsert_employees: % of % linked employees were not found', v_expected - v_linked, v_expected;
  end if;

  insert into core.employees (comax_agent_id, comax_agent_code, full_name)
  select i.comax_agent_id, i.comax_agent_code, i.full_name
  from jsonb_to_recordset(p_inserts) as i(comax_agent_id integer, comax_agent_code text, full_name text);
  get diagnostics v_inserted = row_count;
  return v_linked + v_inserted;
end;
$$;

-- ═════════════════════════ core: החלפת יום שלם ═════════════════════════
-- מחיקת היום והכנסה מחדש בטרנזקציה אחת: מי שקורא באמצע רואה את היום הישן או את
-- החדש, אף פעם לא ערבוב. שלוש בדיקות שמונעות מחיקה בטעות:
--   1. התאריך בטווח סביר.
--   2. יש שורות. יום ריק לא מוחק יום קיים (אותו כלל כמו canReplaceDay בקוד).
--   3. כל שורה שייכת לתאריך שמוחלף.
-- מוחזר {written, removed}: כמה שורות נכתבו, וכמה שורות ישנות נעלמו כי אינן בקובץ החדש.

-- p_rows: [{sale_date, store_id, product_id, qty, revenue, cost, cost_kind}]
create function ingest.replace_sales_day(p_run_id bigint, p_date date, p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_removed integer;
  v_written integer;
begin
  if not exists (select 1 from raw.ingest_runs r where r.id = p_run_id and r.status = 'running') then
    raise exception 'ingest.replace_sales_day: run % is not running', coalesce(p_run_id::text, 'NULL');
  end if;
  if p_date is null or p_date < date '2015-01-01' or p_date > app.today() + 1 then
    raise exception 'ingest.replace_sales_day: invalid date %', coalesce(p_date::text, 'NULL');
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'ingest.replace_sales_day: no rows for %; an existing day is not replaced by an empty one', p_date;
  end if;
  if exists (select 1 from jsonb_to_recordset(p_rows) as r(sale_date date)
             where r.sale_date is distinct from p_date) then
    raise exception 'ingest.replace_sales_day: every row must have sale_date %', p_date;
  end if;

  select count(*) into v_removed
  from core.sales_daily s
  where s.sale_date = p_date
    and not exists (select 1 from jsonb_to_recordset(p_rows) as r(store_id integer, product_id integer)
                    where r.store_id = s.store_id and r.product_id = s.product_id);

  delete from core.sales_daily s where s.sale_date = p_date;

  -- origin = sftp: גם יום שהגיע מהמסד הישן הופך ליום של הצינור.
  insert into core.sales_daily (sale_date, store_id, product_id, qty, revenue, cost, cost_kind, origin, ingest_run_id)
  select p_date, r.store_id, r.product_id, r.qty, r.revenue, r.cost, r.cost_kind, 'sftp', p_run_id
  from jsonb_to_recordset(p_rows)
    as r(store_id integer, product_id integer, qty numeric, revenue numeric, cost numeric, cost_kind text);
  get diagnostics v_written = row_count;

  return jsonb_build_object('written', v_written, 'removed', v_removed);
end;
$$;

-- p_rows: [{comax_doc_id, comax_line_id, sale_date, store_id, product_id, employee_id,
--           qty, revenue, list_price, discount_pct, cost}]
-- שורה שהמפתח שלה (מסמך, שורה) כבר רשום תחת יום אחר עוברת ליום הזה ולא מכשילה את הטעינה.
create function ingest.replace_sale_lines_day(p_run_id bigint, p_date date, p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_removed integer;
  v_written integer;
begin
  if not exists (select 1 from raw.ingest_runs r where r.id = p_run_id and r.status = 'running') then
    raise exception 'ingest.replace_sale_lines_day: run % is not running', coalesce(p_run_id::text, 'NULL');
  end if;
  if p_date is null or p_date < date '2015-01-01' or p_date > app.today() + 1 then
    raise exception 'ingest.replace_sale_lines_day: invalid date %', coalesce(p_date::text, 'NULL');
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'ingest.replace_sale_lines_day: no rows for %; an existing day is not replaced by an empty one', p_date;
  end if;
  if exists (select 1 from jsonb_to_recordset(p_rows) as r(sale_date date)
             where r.sale_date is distinct from p_date) then
    raise exception 'ingest.replace_sale_lines_day: every row must have sale_date %', p_date;
  end if;

  select count(*) into v_removed
  from core.sale_lines s
  where s.sale_date = p_date
    and not exists (select 1 from jsonb_to_recordset(p_rows) as r(comax_doc_id bigint, comax_line_id bigint)
                    where r.comax_doc_id = s.comax_doc_id and r.comax_line_id = s.comax_line_id);

  delete from core.sale_lines s where s.sale_date = p_date;

  insert into core.sale_lines as s
    (comax_doc_id, comax_line_id, sale_date, store_id, product_id, employee_id,
     qty, revenue, list_price, discount_pct, cost, ingest_run_id)
  select r.comax_doc_id, r.comax_line_id, p_date, r.store_id, r.product_id, r.employee_id,
         r.qty, r.revenue, r.list_price, r.discount_pct, r.cost, p_run_id
  from jsonb_to_recordset(p_rows)
    as r(comax_doc_id bigint, comax_line_id bigint, store_id integer, product_id integer, employee_id integer,
         qty numeric, revenue numeric, list_price numeric, discount_pct numeric, cost numeric)
  on conflict (comax_doc_id, comax_line_id) do update
    set sale_date     = excluded.sale_date,
        store_id      = excluded.store_id,
        product_id    = excluded.product_id,
        employee_id   = excluded.employee_id,
        qty           = excluded.qty,
        revenue       = excluded.revenue,
        list_price    = excluded.list_price,
        discount_pct  = excluded.discount_pct,
        cost          = excluded.cost,
        ingest_run_id = excluded.ingest_run_id,
        updated_at    = now();
  get diagnostics v_written = row_count;

  return jsonb_build_object('written', v_written, 'removed', v_removed);
end;
$$;

-- ═════════════════════════ mart ותחזוקה ═════════════════════════

-- mart.refresh_all(p_since): מחזירה את פירוט השלבים, שנשמר ב-ingest_runs.steps.
create function ingest.refresh_mart(p_since date)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select mart.refresh_all(p_since)
$$;

-- mart.refresh_data_status(): נקראת אחרי סגירת הריצה, כדי שהמסכים יראו את מצבה הסופי.
create function ingest.refresh_data_status()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform mart.refresh_data_status();
end;
$$;

-- raw.purge_expired(): מוחקת קבצים שעברו את תקופת השמירה. מחזירה כמה נמחקו.
create function ingest.purge_expired()
returns integer
language sql
security definer
set search_path = ''
as $$
  select raw.purge_expired()
$$;

-- ═════════════════════════ הרשאות ═════════════════════════
-- Postgres נותן EXECUTE ל-PUBLIC כברירת מחדל. מבטלים לכולם, ונותנים רק לתפקיד השירות.
revoke all on all functions in schema ingest from public, anon, authenticated;
grant execute on all functions in schema ingest to service_role;

-- ═════════════════════════ בדיקת סגירה ═════════════════════════
-- app.assert_locked_down() (קובץ 0018) בודק את raw, core, mart ו-app, ועדיין לא
-- מכיר את ingest. עד שהסכמה תתווסף לו, אותן בדיקות רצות כאן על ingest, ועוד שתיים:
-- אין בסכמה שום דבר שאינו פונקציה, ואין ל-anon ול-authenticated אפילו USAGE.
-- ההגירה נכשלת אם משהו נשאר פתוח.
do $$
declare
  v_bad text;
begin
  select string_agg(c.relname, ', ' order by c.relname) into v_bad
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'ingest';
  if v_bad is not null then
    raise exception 'schema ingest must hold functions only, found relations: %', v_bad;
  end if;

  if pg_catalog.has_schema_privilege('anon', 'ingest', 'USAGE')
     or pg_catalog.has_schema_privilege('authenticated', 'ingest', 'USAGE')
     or pg_catalog.has_schema_privilege('anon', 'ingest', 'CREATE')
     or pg_catalog.has_schema_privilege('authenticated', 'ingest', 'CREATE') then
    raise exception 'anon or authenticated has privileges on schema ingest';
  end if;

  select string_agg(p.oid::regprocedure::text, ', ') into v_bad
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'ingest'
    and (pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
         or pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
         or exists (select 1 from pg_catalog.aclexplode(coalesce(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
                    where a.grantee = 0 and a.privilege_type = 'EXECUTE'));
  if v_bad is not null then
    raise exception 'ingest functions executable by anon, authenticated or PUBLIC: %', v_bad;
  end if;

  select string_agg(p.oid::regprocedure::text, ', ') into v_bad
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'ingest'
    and not pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE');
  if v_bad is not null then
    raise exception 'ingest functions the service role cannot execute: %', v_bad;
  end if;

  select string_agg(p.oid::regprocedure::text, ', ') into v_bad
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'ingest'
    and (not p.prosecdef
         or not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) cfg where cfg = 'search_path=""'));
  if v_bad is not null then
    raise exception 'ingest functions that are not security definer with an empty search_path: %', v_bad;
  end if;
end;
$$;

select app.assert_locked_down();
