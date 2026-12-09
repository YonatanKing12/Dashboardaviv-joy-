-- 0031 · הצינור: תמונת מלאי יומית
--
-- שימו לב: ההגירה הזו מגדירה פונקציה שיש בה DELETE (החלפת יום שלם), ולכן נשמרת
-- בנפרד מ-0030, שהיא תוספת בלבד. ה-DELETE מוגבל תמיד ליום אחד (where stock_date = ...).
--
-- המקור: Prt_ItrotStore, היתרה לכל פריט ומחסן. core.stock_daily מחזיק שורה לכל
-- פריט × מחסן × יום שבו הכמות אינה אפס. unit_cost ו-stock_value נשארים ריקים עד
-- שיהיה מקור עלות: העמודה הכספית שבקובץ אינה שווי המלאי.
--
-- אותם כללים כמו ingest.replace_sales_day: מחיקת היום והכנסה מחדש בטרנזקציה אחת,
-- כך שמי שקורא באמצע רואה את התמונה הישנה או את החדשה. נדחים: ריצה שאינה פעילה,
-- תאריך לא סביר, רשימה ריקה (קובץ ריק לא מוחק מלאי קיים), ושורה עם כמות אפס.
-- ימים אחרים אינם נוגעים: כל ריצה מוסיפה או מחליפה יום אחד.
-- מוחזר {written, removed}: כמה שורות נכתבו, וכמה שורות ישנות של אותו יום נעלמו.

-- p_rows: [{store_id, product_id, qty, unit_cost, stock_value}]. unit_cost ו-stock_value רשות.
create function ingest.replace_stock_day(p_run_id bigint, p_date date, p_rows jsonb)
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
    raise exception 'ingest.replace_stock_day: run % is not running', coalesce(p_run_id::text, 'NULL');
  end if;
  if p_date is null or p_date < date '2015-01-01' or p_date > app.today() + 1 then
    raise exception 'ingest.replace_stock_day: invalid date %', coalesce(p_date::text, 'NULL');
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'ingest.replace_stock_day: no rows for %; an existing day is not replaced by an empty one', p_date;
  end if;
  if exists (select 1 from jsonb_to_recordset(p_rows) as r(store_id integer, product_id integer, qty numeric)
             where r.store_id is null or r.product_id is null or r.qty is null or r.qty = 0) then
    raise exception 'ingest.replace_stock_day: every row needs store_id, product_id and a non-zero qty';
  end if;

  with fresh as materialized (
    select r.store_id, r.product_id
    from jsonb_to_recordset(p_rows) as r(store_id integer, product_id integer)
  )
  select count(*) into v_removed
  from core.stock_daily s
  where s.stock_date = p_date
    and not exists (select 1 from fresh f where f.store_id = s.store_id and f.product_id = s.product_id);

  delete from core.stock_daily s where s.stock_date = p_date;

  insert into core.stock_daily (stock_date, store_id, product_id, qty, unit_cost, stock_value, ingest_run_id)
  select p_date, r.store_id, r.product_id, r.qty, r.unit_cost, r.stock_value, p_run_id
  from jsonb_to_recordset(p_rows)
    as r(store_id integer, product_id integer, qty numeric, unit_cost numeric, stock_value numeric);
  get diagnostics v_written = row_count;

  return jsonb_build_object('written', v_written, 'removed', v_removed);
end;
$$;

revoke all on all functions in schema ingest from public, anon, authenticated;
grant execute on all functions in schema ingest to service_role;

comment on table core.stock_daily is
  'תמונת מלאי: שורה לכל פריט × מחסן × יום שבו הכמות אינה אפס. מקור: Prt_ItrotStore, דרך ingest.replace_stock_day. היום הוא היום שבו קומקס כתב את הקובץ.';

select app.assert_locked_down();
