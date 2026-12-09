-- 0030 · הצינור: ספקים, קישור פריט-ספק, ומרשם הקבצים של המלאי
--
-- הקבצים האמיתיים נחתו ב-raw ב-9/12/2026, והמבנה שלהם נקבע מולם (הפירוט, עמודה
-- עמודה, ב-src/ingest/parsers/suppliers.ts ו-stock.ts):
--   Suppliers.txt   מזהה פנימי, מספר ספק מוצג, שם. אין בקובץ אנשי קשר.
--   Prt_Spk.txt     פריט (מזהה פנימי), ספק (מזהה פנימי), "כן" לספק הראשי של הפריט.
--                   אין בו מחיר קנייה.
--
-- ההגירה הזו מוסיפה בלבד: עמודה אחת, שתי פונקציות, ועדכון תיאורים במרשם.
-- אין בה DELETE, DROP או TRUNCATE. הפונקציה שמחליפה יום מלאי נמצאת ב-0031.

-- ═════════════════════════ core.suppliers: המזהה הפנימי ═════════════════════════
-- כמו במחסנים ובפריטים, לספק יש בקומקס שני מספרים: המספר המוצג (comax_code, מה
-- שהמשתמשים מכירים) ומזהה פנימי, שהוא מה שמופיע בקבצים האחרים (Prt_Spk.txt).
-- בלי העמודה הזו אי אפשר לקשר פריט לספק.
alter table core.suppliers add column comax_supplier_id integer unique;

comment on column core.suppliers.comax_code is 'מספר הספק כפי שמוצג בקומקס (עמודה 2 ב-Suppliers.txt). מפתח ה-upsert.';
comment on column core.suppliers.comax_supplier_id is
  'המזהה הפנימי של הספק בקומקס (עמודה 1 ב-Suppliers.txt). זה המספר שב-Prt_Spk.txt. אינו המספר המוצג.';
comment on column core.product_suppliers.is_primary is
  'הספק הראשי של הפריט לפי קומקס (Prt_Spk.txt, עמודה 3). אינו "הספק האחרון שממנו נקנה": זה נגזר מתעודות הכניסה.';

-- ═════════════════════════ מיפוי מזהים: גם ספקים ═════════════════════════
-- זהה ל-0020, ועוד 'suppliers': [{id, comax_code, comax_supplier_id}].
-- create or replace שומר על ההרשאות.
create or replace function ingest.lookup(p_what text)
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
    when 'suppliers' then
      select jsonb_agg(jsonb_build_object('id', s.id, 'comax_code', s.comax_code,
                                          'comax_supplier_id', s.comax_supplier_id) order by s.id)
      into v_out from core.suppliers s;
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

-- ═════════════════════════ core: ספקים ═════════════════════════
-- p_rows: [{comax_code, comax_supplier_id, name}]. upsert לפי מספר הספק.
-- נכתבים רק המזהה הפנימי והשם: is_placeholder ו-is_active לא נשלחים ולא משתנים, וגם
-- לא שום דבר ב-app.supplier_settings. שורה שלא השתנתה לא נכתבת שוב.
-- מחזירה כמה שורות נוספו או השתנו.
create function ingest.upsert_suppliers(p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rows integer;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'ingest.upsert_suppliers: p_rows must be a json array';
  end if;
  -- בלי מספר ספק אין מפתח ל-upsert; בלי מזהה פנימי אי אפשר לקשר אליו פריטים.
  if exists (select 1 from jsonb_to_recordset(p_rows) as r(comax_code integer, comax_supplier_id integer, name text)
             where r.comax_code is null or r.comax_supplier_id is null
                or r.name is null or btrim(r.name) = '') then
    raise exception 'ingest.upsert_suppliers: every row needs comax_code, comax_supplier_id and name';
  end if;

  insert into core.suppliers as s (comax_code, comax_supplier_id, name)
  select r.comax_code, r.comax_supplier_id, r.name
  from jsonb_to_recordset(p_rows) as r(comax_code integer, comax_supplier_id integer, name text)
  on conflict (comax_code) do update
    set comax_supplier_id = excluded.comax_supplier_id, name = excluded.name
    where s.comax_supplier_id is distinct from excluded.comax_supplier_id
       or s.name is distinct from excluded.name;
  get diagnostics v_rows = row_count;
  return v_rows;
end;
$$;

-- ═════════════════════════ core: קישור פריט-ספק ═════════════════════════
-- p_rows: [{product_id, supplier_id, is_primary}]. upsert לפי (מוצר, ספק).
-- נכתב רק is_primary: last_cost ו-supplier_item_code לא נשלחים ולא משתנים.
-- לפריט יש לכל היותר ספק ראשי אחד (אינדקס ייחודי). לכן לפני הכתיבה, ספק ראשי קיים
-- יורד כשהרשימה עצמה מסמנת לאותו מוצר ספק ראשי אחר; אחרת הוא נשאר, כך שאצווה שיש בה
-- רק חלק מהספקים של מוצר לא מבטלת סימון שאצווה אחרת קבעה.
-- קישור שאינו ברשימה לא נמחק: הקובץ נשלח באצוות, ואצווה אינה יודעת מה חסר בקובץ כולו.
-- מחזירה כמה שורות נוספו או השתנו.
create function ingest.upsert_product_suppliers(p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_demoted integer;
  v_written integer;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'ingest.upsert_product_suppliers: p_rows must be a json array';
  end if;
  if exists (select 1 from jsonb_to_recordset(p_rows) as r(product_id integer, supplier_id integer, is_primary boolean)
             where r.product_id is null or r.supplier_id is null or r.is_primary is null) then
    raise exception 'ingest.upsert_product_suppliers: every row needs product_id, supplier_id and is_primary';
  end if;

  with fresh as materialized (
    select r.product_id, r.supplier_id
    from jsonb_to_recordset(p_rows) as r(product_id integer, supplier_id integer, is_primary boolean)
    where r.is_primary
  )
  update core.product_suppliers ps
  set is_primary = false, updated_at = now()
  from fresh f
  where ps.is_primary
    and f.product_id = ps.product_id
    and f.supplier_id <> ps.supplier_id;
  get diagnostics v_demoted = row_count;

  insert into core.product_suppliers as ps (product_id, supplier_id, is_primary)
  select r.product_id, r.supplier_id, r.is_primary
  from jsonb_to_recordset(p_rows) as r(product_id integer, supplier_id integer, is_primary boolean)
  on conflict (product_id, supplier_id) do update
    set is_primary = excluded.is_primary, updated_at = now()
    where ps.is_primary is distinct from excluded.is_primary;
  get diagnostics v_written = row_count;

  return v_demoted + v_written;
end;
$$;

revoke all on all functions in schema ingest from public, anon, authenticated;
grant execute on all functions in schema ingest to service_role;

-- ═════════════════════════ מרשם סוגי הקבצים ═════════════════════════
-- core_target הוא תיאור בלבד; שום קוד במסד אינו מנתב לפיו.
update raw.file_kinds
set layout_status = 'verified',
    description = 'ספקים, 13 עמודות. פוענחו: מזהה פנימי, מספר ספק מוצג, שם. אין בקובץ אנשי קשר'
where kind = 'suppliers';

update raw.file_kinds
set layout_status = 'verified',
    description = 'קישור פריט לספק: פריט, ספק (מזהים פנימיים), "כן" לספק הראשי. אין בו מחיר קנייה'
where kind = 'prt_spk';

update raw.file_kinds
set layout_status = 'verified',
    description = 'יתרות לפי פריט ומחסן: תמונת המלאי. קובץ אחד לחודש (בשמו ה-1 בחודש), והתוכן הוא היתרה ביום שבו קומקס כתב אותו. פוענחו: פריט, מחסן, שנה, חודש, יתרה. העמודה הכספית אינה שווי מלאי'
where kind = 'prt_itrot_store';

update raw.file_kinds
set layout_status = 'verified',
    core_target = null,
    description = 'תנועות בין מחסנים ביום (העברות ותיקוני ספירה): מחסן, מחסן שמנגד, פריט, כמות ושווי עם סימן, שעה. כל תנועה פעמיים, בסימן הפוך. אינו תמונת מלאי; נוחת בלבד'
where kind = 'daily_inventory';

update raw.file_kinds
set description = 'סניפים, 16 עמודות: מזהה פנימי, קוד סניף, שם; השאר ריקות או קבועות. לעיון בלבד: המספר בקובצי המכירות והמלאי הוא מ-Store.txt, ועמודה 4 ב-Store.txt היא המזהה הפנימי מכאן'
where kind = 'snif';

select app.assert_locked_down();
