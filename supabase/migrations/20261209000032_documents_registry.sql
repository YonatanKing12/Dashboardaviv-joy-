-- 0032 · הצינור: תעודות כניסה, החזרות לספק והעברות. מרשם, מחסן איזון הספירות, מיפוי
--
-- הקבצים האמיתיים נחתו ב-raw (5 עד 9/12/2026), והמבנה שלהם נקבע מולם. הפירוט, עמודה
-- עמודה ואיך כל אחת נבדקה, ב-src/ingest/parsers/receipts.ts וב-transfers.ts.
--
-- ההגירה הזו מוסיפה בלבד: עמודה אחת, עדכון של פונקציית המיפוי, ותיאורים במרשם.
-- אין בה DELETE, DROP או TRUNCATE. פונקציות הכתיבה, שיש בהן DELETE, נמצאות ב-0033.

-- ═════════════════════════ core.stores: מחסן איזון הספירות ═════════════════════════
-- תיקון ספירת מלאי נרשם בקומקס כתעודת העברה (470) בין המחסן שנספר לבין מחסן טכני.
-- תעודות כאלה אינן העברות בין מחסנים, ואסור שייכתבו ל-core.transfers. אין ל-kind ערך
-- שמתאר מחסן כזה, והסיווג ב-kind שייך לבעל המערכת; לכן דגל נפרד, שהצינור קורא.
alter table core.stores add column is_stock_adjustment boolean not null default false;

comment on column core.stores.is_stock_adjustment is
  'מחסן טכני שמולו קומקס רושם תיקוני ספירת מלאי. תעודת 470 שאחד הצדדים שלה הוא מחסן כזה אינה נכתבת ל-core.transfers.';

-- המחסן הזה נצפה בנתונים האמיתיים (קוד 90; 39 תעודות ו-2,881 שורות בחמישה ימים, כולל
-- כל השורות בכמות שלילית). התנאי כולל גם את השם, כדי שמסד אחר שבו קוד 90 הוא מחסן
-- רגיל לא יסומן בטעות. במסד שאין בו המחסן, שום שורה לא מתעדכנת.
update core.stores
set is_stock_adjustment = true
where comax_code = 90
  and name = 'איזון ספירות מלאי';

-- ═════════════════════════ מיפוי מזהים: הדגל של המחסן ═════════════════════════
-- זהה ל-0030, ועוד is_stock_adjustment בכל מחסן. create or replace שומר על ההרשאות.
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
                                          'comax_store_id', s.comax_store_id,
                                          'is_stock_adjustment', s.is_stock_adjustment) order by s.id)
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

-- ═════════════════════════ תיאורי עמודות ═════════════════════════
comment on column core.receipts.comax_doc_type is
  'סוג המסמך: ''270'' לתעודת כניסה (Doc270_Lines), ''hechzer_spk'' לתעודת החזרה לספק (קובצי HechzerSpk).';
comment on column core.receipts.comax_doc_id is
  'מזהה התעודה בקומקס. בתעודת כניסה: המזהה הפנימי (עמודה 11 ב-Doc270_Lines). בהחזרה לספק: מספר התעודה, כי אין בקבצים מזהה אחר.';
comment on column core.receipts.received_on is
  'יום הכניסה: מכאן מתחיל השעון. תאריך הקובץ שבו התעודה הגיעה (בשורות ה-270 אין תאריך). בתעודה שנשלחת שוב אינו זז קדימה.';
comment on column core.receipts.total_cost is 'סך שורות התעודה שנכתבו, נטו בלי מע"מ.';
comment on column core.receipt_lines.unit_cost is
  'עלות יחידה נטו: סכום השורה (בלי מע"מ, אחרי הנחה) חלקי הכמות.';
comment on column core.receipt_lines.qty is
  'כמות, תמיד חיובית. בהחזרה לספק (core.receipts.kind = ''supplier_return'') זו הכמות שהוחזרה.';
comment on column core.transfers.comax_doc_id is 'המזהה הפנימי של תעודת ההעברה (עמודה 8 ב-Doc470_Header).';
comment on column core.transfers.qty is 'כמות עם הסימן שבקובץ. תיקוני ספירת מלאי אינם נכתבים לטבלה.';
comment on column core.transfers.unit_cost is 'לא נכתב: המחיר שבשורות ה-470 מלא רק בחלקן, ומשמעותו לא נבדקה.';

-- ═════════════════════════ מרשם סוגי הקבצים ═════════════════════════
-- core_target הוא תיאור בלבד; שום קוד במסד אינו מנתב לפיו.
update raw.file_kinds
set layout_status = 'verified',
    core_target = 'core.receipt_lines',
    description = 'שורות תעודות כניסה (270), 11 עמודות: מספר תעודה, מספר שורה, פריט, כמות, מחיר, הנחה, סכום נטו, מע"מ, מזהה פנימי של התעודה. אין בהן מחסן, ספק או תאריך: נגזרים מ-DailyBuy ומתאריך הקובץ'
where kind = 'doc270_lines';

update raw.file_kinds
set layout_status = 'verified',
    core_target = 'core.receipts',
    description = 'קניות ביום לפי מחסן, פריט וספק (מזהה פנימי), כמות ושווי נטו מהחזרות. סיכום של תעודות הכניסה; ממנו נגזרים המחסן והספק של כל תעודה. שורה עם ספק 0 אינה תעודת כניסה ואינה נכתבת'
where kind = 'daily_buy';

update raw.file_kinds
set description = 'כותרות תעודות כניסה (270). הקובץ לא הגיע מעולם (נכון ל-9/12/2026), ומבנהו לא ידוע. אם יגיע, ינחת בלבד'
where kind = 'doc270_header';

update raw.file_kinds
set layout_status = 'verified',
    core_target = 'core.receipts',
    description = 'כותרות החזרה לספק, 11 עמודות: מספר תעודה, תאריך ושעה, ספק (מזהה פנימי), מחסן. אומת מול 5 תעודות בלבד'
where kind = 'hechzer_spk_header';

update raw.file_kinds
set layout_status = 'verified',
    core_target = 'core.receipt_lines',
    description = 'שורות החזרה לספק, 9 עמודות: מספר תעודה, מספר שורה, פריט, כמות (שלילית), מחיר, הנחה, סכום (שלילי). אומת מול 5 שורות בלבד'
where kind = 'hechzer_spk_lines';

update raw.file_kinds
set layout_status = 'verified',
    core_target = 'core.transfers',
    description = 'כותרות תעודות העברה (470), 8 עמודות: מספר תעודה, תאריך ושעה, מחסן מקור, מחסן יעד, סכום, מזהה פנימי. כולל תיקוני ספירת מלאי (מול מחסן איזון הספירות), שאינם נכתבים'
where kind = 'doc470_header';

update raw.file_kinds
set layout_status = 'verified',
    core_target = 'core.transfers',
    description = 'שורות תעודות העברה (470), 10 עמודות: מספר תעודה, מספר שורה, פריט, כמות עם סימן, מחיר (בחלק מהשורות), מזהה פנימי של התעודה'
where kind = 'doc470_lines';

update raw.file_kinds
set description = 'תנועות בין מחסנים ביום: אותן תעודות 470 בדיוק, מסוכמות לפי מחסן, מחסן שמנגד ופריט, וכל תנועה פעמיים בסימן הפוך. אינו תמונת מלאי; נוחת בלבד'
where kind = 'daily_inventory';

update raw.file_kinds
set description = 'פקודות יומן של הנהלת החשבונות (חובה וזכות), 24 עמודות. יש בו שמות לקוחות בעמודת הפרטים. לא מפוענח, ואין לו שימוש'
where kind = 'htnu';

select app.assert_locked_down();
