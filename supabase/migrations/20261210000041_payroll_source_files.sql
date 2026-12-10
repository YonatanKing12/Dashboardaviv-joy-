-- 0041 · שלושה קבצים של קומקס נוחתים ב-raw: שעות עבודה, יעדים ותגמול לפריט
--
-- תוספת בלבד. הקבצים מגיעים כל לילה ועד עכשיו דווחו כ"לא מוכרים" ולא ירדו. הם חומר הגלם
-- של מדדי השכר שהועלו עד היום ידנית כקובצי אקסל. בשלב הזה הם נוחתים בלבד: המבנה שלהם
-- לא ידוע, ושום דבר לא נכתב מהם ל-core עד שיאומת מול קובץ אמיתי.
--
-- להריץ לפני פריסת הקוד שמזהה אותם (src/ingest/file-kinds.ts): בלי השורות האלה
-- ingest.begin_file דוחה את הקובץ.

insert into raw.file_kinds (kind, file_pattern, cadence, is_enabled, retention_days, layout_status, core_target, description) values
  ('hr_work',          'Hr_Work_{date}.txt',          'daily',  true, null, 'unknown', null, 'שעות עבודה יומיות של עובדים. נוחת בלבד; המבנה לא אומת'),
  ('original_targets', 'Original_Targets_{date}.txt', 'daily',  true, null, 'unknown', null, 'יעדים. נוחת בלבד; המבנה לא אומת'),
  ('reward_for_prt',   'Reward_For_Prt.txt',          'master', true, 90,   'unknown', null, 'תגמול לפריט. נוחת בלבד; המבנה לא אומת')
on conflict (kind) do nothing;

select app.assert_locked_down();
