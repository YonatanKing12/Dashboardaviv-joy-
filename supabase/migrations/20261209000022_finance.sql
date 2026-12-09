-- 0022 · השלמות לכספים (בעלים בלבד, כמו כל המודול)

-- ═════════════════════════ סוגי תנועה ידנית בכרטסת ═════════════════════════
-- "כרטיס אשראי" ו"זיכוי" נשמרו עד עכשיו כ-other וכ-adjustment, והסוג האמיתי היה
-- רק בטקסט התיאור. עכשיו הם סוגים של ממש.
--
-- איך הם משפיעים על הכרטסת ועל היתרה: שניהם זכות, כלומר מקטינים את החוב לספק
-- (תשלום בכרטיס אשראי; זיכוי שהספק נתן). ב-app.supplier_ledger תנועה ידנית עוברת
-- עם debit ו-credit כפי שנשמרו, וב-app.supplier_balance_components היא נסכמת
-- ב-manual_credit. שני ה-views אינם מסתכלים על entry_type של תנועה ידנית, ולכן
-- אין בהם מה לשנות. מה שנוסף הוא אילוץ: שני הסוגים האלה תמיד בצד הזכות, כדי
-- ש"זיכוי" לא יוכל להישמר בטעות כחובה ולהגדיל את היתרה.
-- (זיכוי שהגיע כמסמך מהספק נשאר ב-app.supplier_invoices, document_type = credit_note,
--  ומופיע ב-view עם source = invoice. זה מקור אחר, ואינו נספר ב-manual_credit.)
alter table app.supplier_ledger_entries
  drop constraint supplier_ledger_entries_entry_type_check,
  add constraint supplier_ledger_entries_entry_type_check check (
    entry_type in ('opening_balance', 'bank_transfer', 'cash', 'credit_card', 'credit_note', 'adjustment', 'other')
  ),
  add constraint ledger_entries_credit_types_on_credit_side check (
    entry_type not in ('credit_card', 'credit_note') or (credit > 0 and debit = 0)
  );

-- ═════════════════════════ ייבוא שיקים ═════════════════════════
alter table app.check_import_batches
  add column rows_protected integer not null default 0 check (rows_protected >= 0);

comment on column app.check_import_batches.rows_protected is
  'שורות בקובץ שלא נכתבו כי מספר השיק והספק שלהן שייכים לשיק שהוקלד או שונה ידנית. נכללות גם ב-rows_skipped.';

-- שם מוטב בצורה אחידה, להשוואה בין שיק בלי ספק מקושר לשורה בקובץ. אותם כללים
-- כמו normalizeSupplierName בקוד (modules/finance/domain/supplier-match.ts):
-- אותיות קטנות, רווח אחד, בלי "- מלאי" בסוף או "מלאי -" בהתחלה, ובלי "בע"מ" בסוף.
create function app.normalize_party_name(p_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(
           regexp_replace(
             regexp_replace(
               regexp_replace(
                 regexp_replace(
                   regexp_replace(lower(coalesce(p_name, '')), '^\s+|\s+$', '', 'g'),
                   '\s+', ' ', 'g'),
                 '\s*-\s*מלאי\s*$', ''),
               '^\s*מלאי\s*-\s*', ''),
             '\s*בע(?:["''״׳]|'''')?\s*מ\.?\s*$', ''),
           '^\s+|\s+$', '', 'g')
$$;

-- גרסה חדשה של החלפת השיקים המיובאים. שני שינויים מול הגרסה ב-0008:
--   1. p_bank_name: שם הבנק לכל השיקים בקובץ. שורה שיש לה bank_name משלה גוברת.
--   2. ההגנה על שיק שמשתמש נגע בו נאכפת כאן, ולא רק בקוד: שורה בקובץ שמספר השיק
--      והספק שלה שייכים לשיק יוצא שהוקלד, נסרק או שונה ידנית אינה נכתבת, גם אם
--      הסכום או התאריך שלה שונים. בלי זה, שיק שנדחה ידנית היה חוזר מהקובץ בתאריך
--      המקורי ונספר פעמיים. "אותו ספק": אותו supplier_id; ולשיק בלי ספק מקושר,
--      אותו שם מוטב אחרי app.normalize_party_name. שורה בלי מספר שיק אינה מוגנת
--      כך, כי אין לפי מה לזהות אותה.
-- השאר כמו קודם:
--   נמחקים:  שיקים יוצאים שמקורם import, בסטטוס pending או cleared, שלא נערכו ידנית.
--   נשארים:  ידניים, סרוקים, נכנסים, מבוטלים, וכל שיק מיובא שמשתמש נגע בו.
--   מדולגים: שורות בקובץ שזהות לשיק שנשאר (אותו מספר, סכום, תאריך וספק).
-- p_rows: מערך של {supplier_id, party_name, amount, due_date, check_number,
--         payment_number, issue_date, bank_name}.
-- הפרמטר החדש בסוף ועם ברירת מחדל, ולכן קריאה בשלושת הפרמטרים הישנים ממשיכה
-- לעבוד. הגרסה הישנה נמחקת: שתי גרסאות באותו שם היו הופכות את הקריאה הזאת
-- לדו-משמעית ב-PostgREST, והישנה חסרה את ההגנה.
-- רצה בהרשאות הקורא, כך ש-RLS חל: רק בעלים יכול להריץ אותה בפועל.
drop function app.replace_imported_checks(text, text, jsonb);

create function app.replace_imported_checks(
  p_file_name   text,
  p_file_sha256 text,
  p_rows        jsonb,
  p_bank_name   text default null
)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_batch     bigint;
  v_total     integer;
  v_replaced  integer;
  v_inserted  integer;
  v_protected integer;
  v_bank      text := nullif(btrim(p_bank_name), '');
begin
  if not (select app.is_owner()) then
    raise exception 'only the owner may import checks' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'p_rows must be a JSON array';
  end if;
  v_total := jsonb_array_length(p_rows);
  if v_total = 0 then
    raise exception 'refusing to replace imported checks with an empty file';
  end if;

  insert into app.check_import_batches (file_name, file_sha256, rows_in_file)
  values (p_file_name, p_file_sha256, v_total)
  returning id into v_batch;

  delete from app.checks c
  where c.source = 'import'
    and c.direction = 'outgoing'
    and c.status in ('pending', 'cleared')
    and not c.edited_manually;
  get diagnostics v_replaced = row_count;

  -- שתי הבדיקות רואות את השיקים שנשארו אחרי המחיקה, ולא את מה שמוכנס עכשיו.
  with file_rows as (
    select r.supplier_id, r.party_name, r.amount, r.due_date, r.issue_date,
           nullif(btrim(r.check_number), '') as check_number, r.payment_number,
           coalesce(nullif(btrim(r.bank_name), ''), v_bank) as bank_name
    from jsonb_to_recordset(p_rows) as r(
           supplier_id integer, party_name text, amount numeric, due_date date,
           issue_date date, check_number text, payment_number text, bank_name text)
  ),
  classified as materialized (
    select r.*,
           exists (
             select 1 from app.checks k
             where k.direction = 'outgoing'
               and k.check_number is not distinct from r.check_number
               and k.amount = r.amount
               and k.due_date = r.due_date
               and k.supplier_id is not distinct from r.supplier_id
           ) as is_identical,
           (r.check_number is not null and exists (
             select 1 from app.checks k
             where k.direction = 'outgoing'
               and (k.source <> 'import' or k.edited_manually)
               and k.check_number = r.check_number
               and ((k.supplier_id is not null and k.supplier_id = r.supplier_id)
                    or (k.supplier_id is null and r.supplier_id is null
                        and app.normalize_party_name(k.party_name) = app.normalize_party_name(r.party_name)))
           )) as is_protected
    from file_rows r
  ),
  inserted as (
    insert into app.checks (source, import_batch_id, direction, supplier_id, party_name, amount,
                            due_date, issue_date, check_number, payment_number, bank_name, status)
    select 'import', v_batch, 'outgoing', c.supplier_id, c.party_name, c.amount,
           c.due_date, c.issue_date, c.check_number, c.payment_number, c.bank_name, 'pending'
    from classified c
    where not c.is_identical and not c.is_protected
    returning 1
  )
  select (select count(*) from inserted),
         (select count(*) from classified c where c.is_protected and not c.is_identical)
  into v_inserted, v_protected;

  update app.check_import_batches b
  set rows_inserted  = v_inserted,
      rows_skipped   = v_total - v_inserted,
      rows_replaced  = v_replaced,
      rows_protected = v_protected
  where b.id = v_batch;

  perform app.write_audit('checks.import', 'app.checks', v_batch::text,
                          'ייבוא שיקים: ' || v_inserted || ' נכנסו, ' || v_replaced || ' הוחלפו, '
                            || v_protected || ' לא נכתבו כי השיק שונה ידנית',
                          jsonb_build_object('file', p_file_name, 'rows', v_total,
                                             'protected', v_protected, 'bank_name', v_bank));
  return v_batch;
end;
$$;

-- ═════════════════════════ הרשאות ═════════════════════════
revoke execute on function
  app.normalize_party_name(text),
  app.replace_imported_checks(text, text, jsonb, text)
from public, anon;
grant execute on function
  app.normalize_party_name(text),
  app.replace_imported_checks(text, text, jsonb, text)
to authenticated, service_role;

select app.assert_locked_down();
