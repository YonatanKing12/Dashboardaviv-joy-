-- 0033 · הצינור: כתיבת תעודות כניסה, החזרות לספק והעברות
--
-- שימו לב: שתי הפונקציות כאן מכילות DELETE, ולכן ההגירה נפרדת מ-0032, שהיא תוספת בלבד.
--   ingest.upsert_receipts        מוחקת רק שורות של תעודה שנשלחה שוב ואינן בגרסה החדשה
--                                 שלה, ורק כשאין החלטה שמצביעה עליהן. תעודות אינן נמחקות.
--                                 תעודה שהחלטה בה הייתה עוברת לפריט אחר אינה מתעדכנת.
--   ingest.replace_transfers_day  מוחקת את ההעברות של יום אחד (ושל התעודות שברשימה)
--                                 ומכניסה אותן מחדש, כמו החלפת יום במכר.

-- ═════════════════════════ תעודות כניסה והחזרות לספק ═════════════════════════
-- p_docs: [{comax_doc_type, comax_doc_id, doc_number, kind, supplier_id, store_id,
--           received_on, total_cost, lines: [{line_no, product_id, qty, unit_cost}]}]
--
-- upsert לפי המפתח הטבעי (comax_doc_type, comax_doc_id), ולא מחיקת יום: app.receipt_deadlines
-- ו-app.receipt_decisions מצביעים על התעודות ועל השורות. תעודה שנשלחה שוב מחליפה את
-- עצמה: הכותרת מתעדכנת, שורות מתעדכנות לפי מספר השורה, ושורה שאינה בגרסה החדשה נמחקת,
-- אלא אם החלטה מצביעה עליה (אז היא נשארת ונספרת ב-kept_lines).
-- תעודות שאינן ברשימה לא נוגעים בהן, ורשימה ריקה אינה עושה דבר.
-- received_on של תעודה קיימת אינו זז קדימה: זה היום שממנו נספר חלון ההחזרה, ותעודה
-- שתופיע שוב בקובץ של יום מאוחר יותר לא תאריך אותו.
-- תעודה שנשלחה שוב כשבמספר שורה שיש עליו החלטה נמצא עכשיו פריט אחר (קומקס מספר מחדש
-- את השורות כששורה נמחקת) אינה מתעדכנת כלל: ההחלטה הייתה עוברת בשקט לפריט אחר, והפריט
-- הזה היה נראה מטופל. התעודה נשארת כפי שהייתה ומוחזרת ב-conflict_docs, כדי שהצינור ירשום
-- אותה כשגיאה. שאר התעודות נכתבות כרגיל.
-- הכול בטרנזקציה אחת: כל התעודות (חוץ מאלה שב-conflict_docs) נכתבות, או אף אחת.
-- מחזירה {documents, lines, removed_lines, kept_lines, conflict_docs: [doc_number, ...]}.
create function ingest.upsert_receipts(p_run_id bigint, p_docs jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_docs    integer;
  v_lines   integer;
  v_removed integer;
  v_kept    integer;
  v_conflicts jsonb;
  v_docs_in   jsonb;
begin
  if not exists (select 1 from raw.ingest_runs r where r.id = p_run_id and r.status = 'running') then
    raise exception 'ingest.upsert_receipts: run % is not running', coalesce(p_run_id::text, 'NULL');
  end if;
  if p_docs is null or jsonb_typeof(p_docs) <> 'array' then
    raise exception 'ingest.upsert_receipts: p_docs must be a json array';
  end if;
  if jsonb_array_length(p_docs) = 0 then
    return jsonb_build_object('documents', 0, 'lines', 0, 'removed_lines', 0, 'kept_lines', 0,
                              'conflict_docs', '[]'::jsonb);
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_docs) as d(comax_doc_type text, comax_doc_id bigint, kind text, supplier_id integer,
                                         store_id integer, received_on date, lines jsonb)
    where d.comax_doc_type is null or btrim(d.comax_doc_type) = '' or d.comax_doc_id is null
       or d.kind is null or d.kind not in ('receipt', 'supplier_return')
       or d.supplier_id is null or d.store_id is null
       or d.received_on is null or d.received_on < date '2015-01-01' or d.received_on > app.today() + 1
       or d.lines is null or jsonb_typeof(d.lines) <> 'array' or jsonb_array_length(d.lines) = 0
  ) then
    raise exception 'ingest.upsert_receipts: every document needs comax_doc_type, comax_doc_id, kind, supplier_id, store_id, a valid received_on and at least one line';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_docs) as d(comax_doc_type text, comax_doc_id bigint)
    group by d.comax_doc_type, d.comax_doc_id
    having count(*) > 1
  ) then
    raise exception 'ingest.upsert_receipts: a document appears twice in p_docs';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_docs) as d(lines jsonb),
         jsonb_to_recordset(d.lines) as l(line_no integer, product_id integer, qty numeric, unit_cost numeric)
    where l.line_no is null or l.line_no <= 0 or l.product_id is null
       or l.qty is null or l.qty <= 0 or l.unit_cost is null or l.unit_cost < 0
  ) then
    raise exception 'ingest.upsert_receipts: every line needs line_no > 0, product_id, qty > 0 and unit_cost >= 0';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_docs) as d(comax_doc_type text, comax_doc_id bigint, lines jsonb),
         jsonb_to_recordset(d.lines) as l(line_no integer)
    group by d.comax_doc_type, d.comax_doc_id, l.line_no
    having count(*) > 1
  ) then
    raise exception 'ingest.upsert_receipts: a line number appears twice in one document';
  end if;

  -- תעודות שבהן מספר שורה שיש עליו החלטה מחזיק עכשיו פריט אחר: לא נוגעים בהן.
  select coalesce(jsonb_agg(c.key), '[]'::jsonb)
  into v_conflicts
  from (
    select distinct jsonb_build_object('comax_doc_type', d.comax_doc_type, 'comax_doc_id', d.comax_doc_id,
                                       'doc_number', r.doc_number) as key
    from jsonb_to_recordset(p_docs) as d(comax_doc_type text, comax_doc_id bigint, lines jsonb)
    join core.receipts r on r.comax_doc_type = d.comax_doc_type and r.comax_doc_id = d.comax_doc_id
    join core.receipt_lines rl on rl.receipt_id = r.id
    cross join lateral jsonb_to_recordset(d.lines) as l(line_no integer, product_id integer)
    where l.line_no = rl.line_no
      and l.product_id <> rl.product_id
      and exists (select 1 from app.receipt_decisions x where x.receipt_line_id = rl.id)
  ) c;

  select coalesce(jsonb_agg(e.doc), '[]'::jsonb)
  into v_docs_in
  from jsonb_array_elements(p_docs) as e(doc)
  where not exists (
    select 1 from jsonb_array_elements(v_conflicts) as c(key)
    where c.key ->> 'comax_doc_type' = e.doc ->> 'comax_doc_type'
      and (c.key ->> 'comax_doc_id')::bigint = (e.doc ->> 'comax_doc_id')::bigint
  );

  insert into core.receipts as r
    (comax_doc_type, comax_doc_id, doc_number, kind, supplier_id, store_id, received_on, total_cost, ingest_run_id)
  select d.comax_doc_type, d.comax_doc_id, d.doc_number, d.kind, d.supplier_id, d.store_id, d.received_on,
         d.total_cost, p_run_id
  from jsonb_to_recordset(v_docs_in)
    as d(comax_doc_type text, comax_doc_id bigint, doc_number text, kind text, supplier_id integer,
         store_id integer, received_on date, total_cost numeric)
  on conflict (comax_doc_type, comax_doc_id) do update
    set doc_number    = excluded.doc_number,
        kind          = excluded.kind,
        supplier_id   = excluded.supplier_id,
        store_id      = excluded.store_id,
        received_on   = least(r.received_on, excluded.received_on),
        total_cost    = excluded.total_cost,
        ingest_run_id = excluded.ingest_run_id;
  get diagnostics v_docs = row_count;

  with fresh as materialized (
    select r.id as receipt_id, l.line_no
    from jsonb_to_recordset(v_docs_in) as d(comax_doc_type text, comax_doc_id bigint, lines jsonb)
    join core.receipts r on r.comax_doc_type = d.comax_doc_type and r.comax_doc_id = d.comax_doc_id
    cross join lateral jsonb_to_recordset(d.lines) as l(line_no integer)
  ),
  stale as (
    select rl.id,
           exists (select 1 from app.receipt_decisions x where x.receipt_line_id = rl.id) as decided
    from core.receipt_lines rl
    where rl.receipt_id in (select f.receipt_id from fresh f)
      and not exists (select 1 from fresh f where f.receipt_id = rl.receipt_id and f.line_no = rl.line_no)
  ),
  gone as (
    delete from core.receipt_lines rl
    using stale s
    where rl.id = s.id and not s.decided
    returning rl.id
  )
  select (select count(*) from gone), (select count(*) from stale s where s.decided)
  into v_removed, v_kept;

  insert into core.receipt_lines as rl (receipt_id, line_no, product_id, qty, unit_cost)
  select r.id, l.line_no, l.product_id, l.qty, l.unit_cost
  from jsonb_to_recordset(v_docs_in) as d(comax_doc_type text, comax_doc_id bigint, lines jsonb)
  join core.receipts r on r.comax_doc_type = d.comax_doc_type and r.comax_doc_id = d.comax_doc_id
  cross join lateral jsonb_to_recordset(d.lines)
    as l(line_no integer, product_id integer, qty numeric, unit_cost numeric)
  on conflict (receipt_id, line_no) do update
    set product_id = excluded.product_id,
        qty        = excluded.qty,
        unit_cost  = excluded.unit_cost;
  get diagnostics v_lines = row_count;

  return jsonb_build_object('documents', v_docs, 'lines', v_lines,
                            'removed_lines', v_removed, 'kept_lines', v_kept,
                            'conflict_docs', (select coalesce(jsonb_agg(c.key ->> 'doc_number'), '[]'::jsonb)
                                              from jsonb_array_elements(v_conflicts) as c(key)));
end;
$$;

-- ═════════════════════════ העברות בין מחסנים ═════════════════════════
-- p_rows: [{comax_doc_id, line_no, from_store_id, to_store_id, product_id, qty}]
--
-- אותם כללים כמו ingest.replace_sales_day: היום נמחק ונכתב מחדש בטרנזקציה אחת. נדחים:
-- ריצה שאינה פעילה, תאריך לא סביר, רשימה ריקה (קובץ ריק לא מוחק יום קיים), ושורה חסרה.
-- נמחקות גם שורות של התעודות שברשימה שרשומות תחת יום אחר, כדי שתעודה לא תופיע פעמיים.
-- שום טבלה אינה מצביעה על core.transfers, ולכן מחיקה והכנסה מחדש בטוחות.
-- מחזירה {written, removed}.
create function ingest.replace_transfers_day(p_run_id bigint, p_date date, p_rows jsonb)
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
    raise exception 'ingest.replace_transfers_day: run % is not running', coalesce(p_run_id::text, 'NULL');
  end if;
  if p_date is null or p_date < date '2015-01-01' or p_date > app.today() + 1 then
    raise exception 'ingest.replace_transfers_day: invalid date %', coalesce(p_date::text, 'NULL');
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'ingest.replace_transfers_day: no rows for %; an existing day is not replaced by an empty one', p_date;
  end if;
  if exists (select 1 from jsonb_to_recordset(p_rows)
               as r(comax_doc_id bigint, line_no integer, from_store_id integer, to_store_id integer,
                    product_id integer, qty numeric)
             where r.comax_doc_id is null or r.line_no is null or r.line_no <= 0
                or r.from_store_id is null or r.to_store_id is null or r.product_id is null or r.qty is null) then
    raise exception 'ingest.replace_transfers_day: every row needs comax_doc_id, line_no > 0, from_store_id, to_store_id, product_id and qty';
  end if;

  with fresh as materialized (
    select r.comax_doc_id, r.line_no
    from jsonb_to_recordset(p_rows) as r(comax_doc_id bigint, line_no integer)
  )
  select count(*) into v_removed
  from core.transfers t
  where t.transfer_date = p_date
    and not exists (select 1 from fresh f where f.comax_doc_id = t.comax_doc_id and f.line_no = t.line_no);

  delete from core.transfers t
  where t.transfer_date = p_date
     or t.comax_doc_id in (select r.comax_doc_id from jsonb_to_recordset(p_rows) as r(comax_doc_id bigint));

  insert into core.transfers
    (comax_doc_id, line_no, transfer_date, from_store_id, to_store_id, product_id, qty, ingest_run_id)
  select r.comax_doc_id, r.line_no, p_date, r.from_store_id, r.to_store_id, r.product_id, r.qty, p_run_id
  from jsonb_to_recordset(p_rows)
    as r(comax_doc_id bigint, line_no integer, from_store_id integer, to_store_id integer,
         product_id integer, qty numeric);
  get diagnostics v_written = row_count;

  return jsonb_build_object('written', v_written, 'removed', v_removed);
end;
$$;

revoke all on all functions in schema ingest from public, anon, authenticated;
grant execute on all functions in schema ingest to service_role;

comment on table core.receipts is
  'תעודות כניסה (kind = receipt) והחזרות לספק (supplier_return). מקור: Doc270_Lines עם DailyBuy, וקובצי HechzerSpk, דרך ingest.upsert_receipts. תעודה שאי אפשר לקבוע לה מחסן וספק אינה נכתבת.';
comment on table core.transfers is
  'העברות בין מחסנים, שורה לכל שורת תעודת 470. מקור: Doc470_Header ו-Doc470_Lines, דרך ingest.replace_transfers_day. בלי תיקוני ספירת מלאי.';

select app.assert_locked_down();
