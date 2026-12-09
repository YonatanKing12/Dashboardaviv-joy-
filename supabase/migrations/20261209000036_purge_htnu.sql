-- 0036 · מחיקת קובצי Htnu שכבר נחתו ב-raw
--
-- שימו לב: ההגירה הזו מוחקת נתונים (DELETE) ודורשת אישור של אדם לפני ההרצה.
-- היא נפרדת מ-0035 (החסימה עצמה), כדי שאת החסימה אפשר יהיה להריץ בלי המחיקה.
--
-- מה נמחק: רק קבצים מסוג 'htnu', עם השורות ובעיות הפענוח שלהם. בזמן הכתיבה
-- (10/12/2026) אלה 7 קבצים ו-6,796 שורות. שום סוג אחר אינו נוגע, ושום דבר ב-core
-- או ב-mart אינו תלוי בקבצים האלה: Htnu לא פוענח מעולם.
--
-- להריץ אחרי 0035 ואחרי שהקוד שחוסם את Htnu נפרס. אחרת הריצה הבאה תנחית את הקובץ
-- שוב, וצריך יהיה למחוק פעם נוספת. הרצה חוזרת אינה מזיקה.

delete from raw.parse_errors e
where e.file_id in (select f.id from raw.files f where f.kind = 'htnu');

delete from raw.file_lines l
where l.file_id in (select f.id from raw.files f where f.kind = 'htnu');

delete from raw.files f
where f.kind = 'htnu';

select app.assert_locked_down();
