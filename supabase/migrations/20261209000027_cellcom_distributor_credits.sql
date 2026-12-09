-- 0027 · סלקום: סיכום שנתי של הזיכויים מהמפיץ
--
-- מסך "מה המפיץ חייב לנו" משווה את הזיכוי הצפוי (app.cellcom_yearly) לזיכויים
-- שהתקבלו בפועל. עד עכשיו הזיכויים נקראו שורה-שורה מ-app.supplier_invoices
-- ונסכמו בקוד, והקריאה נחתכה בתקרת 1,000 השורות של PostgREST: סכום חלקי בלי
-- שום סימן. ה-view כאן מסכם במסד ומחזיר שורה אחת לשנה.
--
-- מי המפיץ: ההגדרה cellcom.distributor_supplier_id ב-app.settings (מספר, מזהה
-- הספק ב-core.suppliers; נשמרת ממסך הגדרות סלקום). בלי הגדרה אין שורות.
-- מה נספר: מסמכי הספק הזה מסוג "זיכוי" (credit_note, תמיד בצד הזכות לפי אילוץ
-- הטבלה) שאושרו. מסמך שממתין לאישור או שנדחה אינו זיכוי שהתקבל. הסכום בטבלה
-- תמיד חיובי. השנה לפי תאריך המסמך.
--
-- security_invoker, כמו ה-views של 0023: מה שחוזר נקבע לפי RLS של
-- app.supplier_invoices ושל app.settings, ושתיהן לבעלים בלבד (ההגדרה נשמרת עם
-- read_roles = {owner}). התנאי המפורש על is_owner אומר את אותו דבר כאן, כך
-- שהרחבה עתידית של הקריאה באחת הטבלאות לא תחשוף את הסיכום בלי החלטה.
create view app.cellcom_distributor_credits_yearly with (security_invoker = true) as
select extract(year from i.issue_date)::integer as year,
       i.supplier_id,
       count(*)::integer                        as documents,
       sum(i.amount)                            as amount,
       max(i.issue_date)                        as last_credit_date
from app.supplier_invoices i
where (select app.is_owner())
  and i.supplier_id = (select app.setting_number('cellcom.distributor_supplier_id'))
  and i.document_type = 'credit_note'
  and i.status = 'approved'
group by 1, i.supplier_id;

comment on view app.cellcom_distributor_credits_yearly is
  'הודעות הזיכוי המאושרות מהמפיץ של סלקום (ההגדרה cellcom.distributor_supplier_id), לשנה: מספר מסמכים, סכום, ותאריך הזיכוי האחרון. לבעלים בלבד; לכל אחד אחר 0 שורות.';

-- ═════════════════════════ הרשאות ═════════════════════════
grant select on app.cellcom_distributor_credits_yearly to authenticated, service_role;

select app.assert_locked_down();
