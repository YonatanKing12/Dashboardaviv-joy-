-- 0034 · הצינור: עלות המוצרים (core.product_costs) ועלות המכירות
--
-- תוספת בלבד: אין בהגירה הזו DELETE, DROP או TRUNCATE, גם לא בתוך הפונקציות.
-- חייבת לרוץ לפני פריסת הקוד שקורא ל-ingest.upsert_product_costs ול-ingest.fill_sales_costs.
--
-- מאיפה העלות (אומת מול הקבצים האמיתיים, 10/12/2026):
--   PriceListsItems, מחירון מספר 5: "קנייה אחרונה", נטו בלי מע"מ. המחיר שבו שווה
--   בדיוק לעלות היחידה בתעודת הכניסה האחרונה של הפריט (67 מתוך 67 בקובץ של היום
--   שאחרי התעודה). ביום שבו נכנסת תעודה, הפריט חסר במחירון של אותו יום, וחוזר למחרת
--   עם המחיר החדש. לכן יש שני מקורות, ושניהם מאותו סוג (last_purchase):
--     price_list  המחירון של היום, valid_from = תאריך הקובץ.
--     receipt     שורת תעודת כניסה (270), valid_from = יום הכניסה. ממלא את היום שבו
--                 הפריט חסר במחירון.
--   שאר המחירונים (כמאה) אינם נקראים: מה הם לא אומת.
--
-- הכללים:
--   - שורה נכתבת רק כשהעלות שונה מהעלות האחרונה שבתוקף באותו יום (הטבלה מחזיקה
--     שינויים, לא תמונה יומית). שורות של ימים מאוחרים יותר אינן נוגעות.
--   - באותו יום, תעודת כניסה גוברת על המחירון; המחירון אינו דורס שורה שמקורה בתעודה.
--   - עלות אפס או שלילית נדחית: אפס במחירון פירושו "אין מחיר", לא "חינם".
--   - שום שורה אינה נמחקת. פריט שנעלם מהמחירון נשאר עם העלות האחרונה שלו.

alter table core.product_costs
  add column source text check (source in ('price_list', 'receipt', 'legacy'));

comment on column core.product_costs.source is
  'מאיפה השורה: price_list = מחירון 5 ("קנייה אחרונה") ב-PriceListsItems; receipt = שורת תעודת כניסה (270); legacy = העברה מהמערכת הישנה. NULL = לא נרשם.';
comment on table core.product_costs is
  'עלות יחידה נטו לאורך זמן; שורה רק כשהעלות משתנה. נכתבת דרך ingest.upsert_product_costs. valid_from הוא היום שממנו העלות חלה: מכירה מקבלת את העלות האחרונה שבתוקף ביום המכירה, ועלות חדשה אינה משנה ימים שלפניה.';

-- p_rows: [{product_id, unit_cost}]. מוצר מופיע פעם אחת לכל היותר.
-- מוחזר {written, unchanged}: כמה שורות נוספו או עודכנו, וכמה לא נכתבו כי העלות לא השתנתה
-- (או כי באותו יום כבר רשומה עלות מתעודת כניסה).
create function ingest.upsert_product_costs(
  p_run_id bigint,
  p_date   date,
  p_kind   text,
  p_source text,
  p_rows   jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_total   integer;
  v_written integer;
begin
  if not exists (select 1 from raw.ingest_runs r where r.id = p_run_id and r.status = 'running') then
    raise exception 'ingest.upsert_product_costs: run % is not running', coalesce(p_run_id::text, 'NULL');
  end if;
  if p_date is null or p_date < date '2015-01-01' or p_date > app.today() + 1 then
    raise exception 'ingest.upsert_product_costs: invalid date %', coalesce(p_date::text, 'NULL');
  end if;
  -- רק הסוג שאומת מול הקבצים. סוג אחר דורש הגירה, ולפניה אימות.
  if p_kind is distinct from 'last_purchase' then
    raise exception 'ingest.upsert_product_costs: cost kind % is not fed by the pipeline', coalesce(p_kind, 'NULL');
  end if;
  if p_source is null or p_source not in ('price_list', 'receipt') then
    raise exception 'ingest.upsert_product_costs: unknown source %', coalesce(p_source, 'NULL');
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'ingest.upsert_product_costs: no rows for %', p_date;
  end if;
  if exists (select 1 from jsonb_to_recordset(p_rows) as r(product_id integer, unit_cost numeric)
             -- נבדק אחרי העיגול לארבע ספרות, כמו שנשמר: עלות שמתעגלת ל-0 אינה עלות.
             where r.product_id is null or r.unit_cost is null or round(r.unit_cost, 4) <= 0) then
    raise exception 'ingest.upsert_product_costs: every row needs product_id and a positive unit_cost';
  end if;
  select count(*) into v_total from jsonb_to_recordset(p_rows) as r(product_id integer);
  if v_total <> (select count(distinct r.product_id) from jsonb_to_recordset(p_rows) as r(product_id integer)) then
    raise exception 'ingest.upsert_product_costs: a product appears twice';
  end if;

  with fresh as materialized (
    select r.product_id, round(r.unit_cost, 4) as unit_cost
    from jsonb_to_recordset(p_rows) as r(product_id integer, unit_cost numeric)
  ),
  prev as (
    -- העלות האחרונה שבתוקף ביום הזה, לכל מוצר.
    select distinct on (c.product_id) c.product_id, c.unit_cost, c.valid_from, c.source
    from core.product_costs c
    join fresh f on f.product_id = c.product_id
    where c.cost_kind = p_kind and c.valid_from <= p_date
    order by c.product_id, c.valid_from desc
  )
  insert into core.product_costs (product_id, cost_kind, valid_from, unit_cost, source)
  select f.product_id, p_kind, p_date, f.unit_cost, p_source
  from fresh f
  left join prev p on p.product_id = f.product_id
  where p.product_id is null
     or (p.unit_cost <> f.unit_cost
         and not (p.valid_from = p_date and p.source = 'receipt' and p_source = 'price_list'))
  on conflict (product_id, cost_kind, valid_from) do update
    set unit_cost = excluded.unit_cost, source = excluded.source, updated_at = now();
  get diagnostics v_written = row_count;

  return jsonb_build_object('written', v_written, 'unchanged', v_total - v_written);
end;
$$;

-- משלימה עלות לשורות מכירה שאין להן עלות, מהתאריך הנתון והלאה.
--
-- למה צריך אותה: קובץ מכירות שכבר נטען ולא השתנה אינו נטען שוב, ולכן יום שנטען לפני
-- שהעלות שלו הגיעה היה נשאר בלי עלות לתמיד.
--
-- מה היא לא עושה:
--   - לא משנה עלות שכבר רשומה. רק שורות עם cost ריק מתמלאות.
--   - לא נותנת למכירה עלות שנכנסה לתוקף אחריה: הכלל הוא זה של core.unit_cost_on
--     (העלות האחרונה ש-valid_from שלה אינו מאוחר מיום המכירה).
--   - לא נוגעת בהיסטוריה שהועברה מהמערכת הישנה (origin = 'legacy'), שעלותה ריקה בהחלטה.
-- מוחזר {sales_daily, sale_lines, first_date}; first_date ריק כששום שורה לא התמלאה.
create function ingest.fill_sales_costs(p_run_id bigint, p_from date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_daily integer;
  v_lines integer;
  v_first_daily date;
  v_first_lines date;
begin
  if not exists (select 1 from raw.ingest_runs r where r.id = p_run_id and r.status = 'running') then
    raise exception 'ingest.fill_sales_costs: run % is not running', coalesce(p_run_id::text, 'NULL');
  end if;
  if p_from is null or p_from < date '2015-01-01' then
    raise exception 'ingest.fill_sales_costs: invalid date %', coalesce(p_from::text, 'NULL');
  end if;

  with picked as materialized (
    select s.sale_date, s.store_id, s.product_id, pc.unit_cost, pc.cost_kind
    from core.sales_daily s
    cross join lateral (
      select c.unit_cost, c.cost_kind
      from core.product_costs c
      where c.product_id = s.product_id and c.valid_from <= s.sale_date
      order by case c.cost_kind when 'moving_avg' then 1 when 'last_purchase' then 2 else 3 end,
               c.valid_from desc
      limit 1
    ) pc
    where s.sale_date >= p_from and s.cost is null and s.origin <> 'legacy'
  ),
  done as (
    update core.sales_daily s
    set cost = round(s.qty * p.unit_cost, 2), cost_kind = p.cost_kind, updated_at = now()
    from picked p
    where s.sale_date = p.sale_date and s.store_id = p.store_id and s.product_id = p.product_id
      and s.cost is null
    returning s.sale_date
  )
  select count(*), min(d.sale_date) into v_daily, v_first_daily from done d;

  with picked as materialized (
    select l.id, pc.unit_cost
    from core.sale_lines l
    cross join lateral (
      select c.unit_cost
      from core.product_costs c
      where c.product_id = l.product_id and c.valid_from <= l.sale_date
      order by case c.cost_kind when 'moving_avg' then 1 when 'last_purchase' then 2 else 3 end,
               c.valid_from desc
      limit 1
    ) pc
    where l.sale_date >= p_from and l.cost is null
  ),
  done as (
    update core.sale_lines l
    set cost = round(l.qty * p.unit_cost, 2), updated_at = now()
    from picked p
    where l.id = p.id and l.cost is null
    returning l.sale_date
  )
  select count(*), min(d.sale_date) into v_lines, v_first_lines from done d;

  return jsonb_build_object(
    'sales_daily', v_daily,
    'sale_lines', v_lines,
    'first_date', least(v_first_daily, v_first_lines)
  );
end;
$$;

revoke all on all functions in schema ingest from public, anon, authenticated;
grant execute on all functions in schema ingest to service_role;

-- ═════════════════════════ מרשם סוגי הקבצים ═════════════════════════
update raw.file_kinds
set layout_status = 'verified',
    core_target = 'core.product_costs',
    description = 'מחירונים, 8 עמודות: מספר מחירון, פריט (מזהה פנימי), תאריך הקובץ, מחיר (פעמיים). כמאה מחירונים בקובץ. נקרא רק מחירון 5, "קנייה אחרונה" נטו: אומת מול תעודות הכניסה. מחירון 4 נראה כמחירון המכירה (לא אומת, לא נקרא); השאר לא ידועים'
where kind = 'price_lists_items';

update raw.file_kinds
set description = 'כרטיס פריט, 49 עמודות. פוענחו: מזהה, קוד, שם, מחלקה, קבוצה. אין בקובץ עלות, מחיר קנייה או מחיר מכירה (נבדק 10/12/2026)'
where kind = 'prt';

select app.assert_locked_down();
