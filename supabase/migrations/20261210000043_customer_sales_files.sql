-- 0043 · שלושה קבצים נוספים של קומקס נוחתים ב-raw: מכירות לקוחות (כותרות ושורות) ויתרות יומיות
--
-- תוספת בלבד. "מכירות לקוחות" (KupaDocLk) הן המכירות שלא עברו בקופה: חשבוניות והזמנות,
-- עם קוד הסוכן על כל מסמך. בלעדיהן לכ-14% מהמחזור אין סוכן, ואי אפשר לסנן סוכן מסוים
-- מהחישובים. הממשק מופעל בקומקס רק לפי בקשת הלקוח; הבקשה נשלחה ב-10/12/2026, יחד עם
-- בקשה להורדה של 90 יום אחורה. הקבצים נוחתים בלבד: שום דבר לא נכתב מהם ל-core עד
-- שהמבנה יאומת מול קובץ אמיתי.
--
-- להריץ לפני פריסת הקוד שמזהה אותם (src/ingest/file-kinds.ts).

insert into raw.file_kinds (kind, file_pattern, cadence, is_enabled, retention_days, layout_status, core_target, description) values
  ('kupa_doc_lk_header',   'KupaDocLk_Header_{date}.txt',    'daily', true, null, 'unknown', null, 'מכירות לקוחות שלא בקופה, כותרות: מסמך, מחסן, סוכן, לקוח (קוד פנימי בלבד), סכום. נוחת בלבד'),
  ('kupa_doc_lk_lines',    'KupaDocLk_Lines_{date}.txt',     'daily', true, null, 'unknown', null, 'מכירות לקוחות שלא בקופה, שורות: פריט, כמות, סכום נטו, עלות, סוכן. נוחת בלבד'),
  ('prt_itrot_store_yomi', 'Prt_ItrotStore_Yomi_{date}.txt', 'daily', true, null, 'unknown', null, 'יתרות מלאי יומיות לפי פריט ומחסן. נוחת בלבד')
on conflict (kind) do nothing;

select app.assert_locked_down();
