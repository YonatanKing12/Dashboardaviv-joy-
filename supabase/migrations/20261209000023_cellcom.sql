-- 0023 · השלמות לסלקום
--
-- שלוש קריאות במודול משכו שורות גולמיות וסיכמו בקוד, ונחתכו בתקרת 1,000 השורות
-- של PostgREST. שלושת ה-views כאן מסכמים במסד ומחזירים מעט שורות.
-- כולם security_invoker: מה שחוזר נקבע לפי RLS של app.cellcom_sales (בעלים הכול,
-- מנהל את הסניף שלו, סוכן את המכירות של עצמו). אין כאן מדיניות חדשה.
--
-- עמלה: טבלת התעריפים נראית לבעלים בלבד (העמלה היא רווח העסק). אצל כל אחד אחר
-- commission יוצא NULL, כמו ב-app.cellcom_monthly, וגם units_without_rate יוצא
-- NULL: אחרת מי שאינו רואה תעריפים היה מקבל "לכל המכירות אין תעריף", וזה לא נכון.
-- התעריף של מכירה הוא האחרון שתאריך התחילה שלו אינו מאוחר מיום המכירה.
--
-- מכירת סלקום על ידי מנהל או בעלים (מכירה ישנה, או בשם סוכן): אין צורך בשינוי.
-- 0017 כבר מרשה: cellcom_sales_owner (הכול) ו-cellcom_sales_manager_insert (מנהל,
-- בסניף שלו בלבד). מה שחוסם היום הוא הקוד, לא המסד.

-- ═════════════════════════ סיכום שנתי ("כמה חייבים לנו") ═════════════════════════
-- שורה לכל שנה וסניף. הבעלים מסכם את שורות השנה; מספר השורות הוא מספר הסניפים.
create view app.cellcom_yearly with (security_invoker = true) as
select extract(year from s.sale_date)::integer as year,
       s.store_id,
       count(*)::integer                       as units,
       sum(s.amount)                           as amount,
       sum(r.amount_per_unit)                  as commission,
       case when (select app.is_owner())
            then (count(*) filter (where r.amount_per_unit is null))::integer end as units_without_rate
from app.cellcom_sales s
left join lateral (
  select c.amount_per_unit
  from app.cellcom_commission_rates c
  where c.valid_from <= s.sale_date
  order by c.valid_from desc
  limit 1
) r on true
where s.status = 'active'
group by 1, s.store_id;

comment on view app.cellcom_yearly is
  'מכירות סלקום פעילות לשנה ולסניף. commission = סך העמלה של המכירות שיש להן תעריף; units_without_rate = מכירות בלי תעריף בתאריך המכירה. שתיהן NULL למי שאינו בעלים.';

-- ═════════════════════════ סיכום חודשי לפי סניף וסוכן ═════════════════════════
-- שורה לכל חודש, סניף וסוכן. sale_days הם הימים שבהם נרשמה מכירה: מספר "ימי
-- המכירה" של החודש כולו הוא מספר הימים השונים באיחוד, ואי אפשר לקבל אותו מחיבור
-- של active_days בין השורות.
create view app.cellcom_monthly_by_agent with (security_invoker = true) as
select date_trunc('month', s.sale_date)::date  as month,
       s.store_id,
       s.employee_id,
       count(*)::integer                       as units,
       sum(s.amount)                           as amount,
       sum(r.amount_per_unit)                  as commission,
       case when (select app.is_owner())
            then (count(*) filter (where r.amount_per_unit is null))::integer end as units_without_rate,
       count(distinct s.sale_date)::integer    as active_days,
       array_agg(distinct s.sale_date order by s.sale_date) as sale_days
from app.cellcom_sales s
left join lateral (
  select c.amount_per_unit
  from app.cellcom_commission_rates c
  where c.valid_from <= s.sale_date
  order by c.valid_from desc
  limit 1
) r on true
where s.status = 'active'
group by 1, s.store_id, s.employee_id;

comment on view app.cellcom_monthly_by_agent is
  'מכירות סלקום פעילות לחודש, סניף וסוכן. commission ו-units_without_rate כמו ב-app.cellcom_yearly.';

-- ═════════════════════════ מכירות מאז צילום המלאי ═════════════════════════
-- מול הצילום האחרון (לפי תאריך הצילום, ואחריו לפי זמן ההעלאה): כמה מכירות פעילות
-- נרשמו אחרי תאריך הצילום, לפי דגם ולפי המחסן שעליו נרשמה המכירה. מכירה מיום
-- הצילום עצמו אינה נספרת: הצילום כבר כולל אותה. model_key ריק = דגם "אחר".
-- השיוך של מחסן סלקום לסניף האם שלו נשאר בקוד (mart.stores.parent_store_id).
-- מי שאינו רואה צילומים (סוכן) מקבל 0 שורות.
create view app.cellcom_sales_since_snapshot with (security_invoker = true) as
with latest as (
  select n.id, n.snapshot_date
  from app.cellcom_stock_snapshots n
  order by n.snapshot_date desc, n.created_at desc, n.id desc
  limit 1
)
select l.id as snapshot_id, l.snapshot_date, s.store_id, s.model_key,
       count(*)::integer as units
from latest l
join app.cellcom_sales s on s.status = 'active' and s.sale_date > l.snapshot_date
group by l.id, l.snapshot_date, s.store_id, s.model_key;

-- ═════════════════════════ העלאת מלאי ═════════════════════════
-- הצילום וכל שורותיו יחד, או כלום. בעלים בלבד, כמו מדיניות הכתיבה של שתי הטבלאות.
-- p_items: מערך של {store_id, sku, item_name, model_key, qty, unit_price}.
-- אותו קובץ פעמיים נכשל ב-23505 (source_hash ייחודי), כמו בהכנסה ישירה.
create function app.save_cellcom_stock_snapshot(
  p_snapshot_date date,
  p_source_file   text,
  p_source_hash   text,
  p_total_qty     integer,
  p_total_value   numeric,
  p_items         jsonb
)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_id bigint;
begin
  if not (select app.is_owner()) then
    raise exception 'only the owner may upload cellcom stock' using errcode = '42501';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'p_items must be a non-empty JSON array' using errcode = '22023';
  end if;
  if p_snapshot_date > app.today() then
    raise exception 'snapshot date is in the future' using errcode = '22023';
  end if;

  insert into app.cellcom_stock_snapshots (snapshot_date, source_file, source_hash, total_qty, total_value)
  values (p_snapshot_date, p_source_file, p_source_hash, p_total_qty, p_total_value)
  returning id into v_id;

  insert into app.cellcom_stock_items (snapshot_id, store_id, sku, item_name, model_key, qty, unit_price)
  select v_id, i.store_id, i.sku, i.item_name, i.model_key, i.qty, i.unit_price
  from jsonb_to_recordset(p_items) as i(
         store_id integer, sku text, item_name text, model_key text, qty integer, unit_price numeric);

  return v_id;
end;
$$;

-- ═════════════════════════ הרשאות ═════════════════════════
grant select on app.cellcom_yearly, app.cellcom_monthly_by_agent, app.cellcom_sales_since_snapshot
  to authenticated, service_role;
revoke execute on function app.save_cellcom_stock_snapshot(date, text, text, integer, numeric, jsonb) from public, anon;
grant execute on function app.save_cellcom_stock_snapshot(date, text, text, integer, numeric, jsonb)
  to authenticated, service_role;

select app.assert_locked_down();
