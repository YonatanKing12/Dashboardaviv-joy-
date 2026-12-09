-- 0025 · צינור הנתונים: מרשם הקבצים ומצב הנתונים
--
-- פונקציות הכתיבה של הצינור עצמו (נחיתה ב-raw, upsert ל-core) נמצאות ב-0020 ואינן כאן.

-- ═════════════════════════ מרשם סוגי הקבצים ═════════════════════════
-- לפי הזמנת העבודה מול קומקס (מאי 2026): מסמך 270 הוא תעודת כניסה, ומסמך 470 הוא
-- תעודת העברה. במרשם מ-0004 היעדים היו הפוכים, לפי הנחה של מסמכים ישנים יותר.
-- לא אומת מול קובץ: עד שתעודה אחת תושווה לקומקס, זו עדיין הנחה, רק מבוססת יותר.
-- core_target הוא תיאור בלבד; שום קוד במסד אינו מנתב לפיו.
update raw.file_kinds
set core_target = 'core.receipt_lines',
    description = 'שורות תעודת כניסה (270). לפי הזמנת העבודה מול קומקס; לא אומת מול קובץ. חסר מחסן המקור'
where kind = 'doc270_lines';

update raw.file_kinds
set core_target = 'core.transfers',
    description = 'שורות תעודת העברה (470). לפי הזמנת העבודה מול קומקס; לא אומת מול קובץ. המבנה לא פוענח'
where kind = 'doc470_lines';

-- ארבעה סוגים שהצינור מזהה ועד עכשיו לא יכול היה להנחית, כי raw.begin_file()
-- דוחה סוג שאינו במרשם. בינתיים קומקס מוחק אותם מהשרת אחרי כמה ימים.
-- השמות והתבניות זהים ל-src/ingest/file-kinds.ts (התבנית הראשונה של כל סוג).
-- קובצי תנועות: נשמרים לתמיד, כמו שאר התעודות.
insert into raw.file_kinds (kind, file_pattern, cadence, is_enabled, retention_days, layout_status, core_target, description) values
  ('doc270_header',      'Doc270_Header_{date}.txt',     'daily', true, null, 'unknown', 'core.receipts',
   'כותרות תעודת כניסה (270): כנראה ספק, מחסן ותאריך. לפי הזמנת העבודה; לא אומת מול קובץ'),
  ('doc470_header',      'Doc470_Header_{date}.txt',     'daily', true, null, 'unknown', 'core.transfers',
   'כותרות תעודת העברה (470): כנראה מחסן המקור. לפי הזמנת העבודה; לא אומת מול קובץ'),
  ('hechzer_spk_header', 'HechzerSpk_Header_{date}.txt', 'daily', true, null, 'unknown', 'core.receipts',
   'כותרות החזרה לספק. המבנה לא פוענח'),
  ('hechzer_spk_lines',  'HechzerSpk_Lines_{date}.txt',  'daily', true, null, 'unknown', 'core.receipt_lines',
   'שורות החזרה לספק. המבנה לא פוענח');

comment on column core.receipts.comax_doc_type is
  'סוג המסמך בקומקס. תעודת כניסה היא 270 לפי הזמנת העבודה (לא אומת מול קובץ); החזרה לספק מגיעה בקובצי HechzerSpk.';

-- ═════════════════════════ מצב הנתונים ═════════════════════════
-- הבעיה: mart.refresh_all() קוראת ל-mart.refresh_data_status() בסופה, אבל הצינור
-- קורא ל-refresh_all כשהריצה עדיין מסומנת running. כך mart.data_status הציג
-- "running" גם אחרי שהריצה הסתיימה, ו-last_success_at לא כלל אותה, עד הריצה הבאה.
--
-- התיקון: mart.data_status מתעדכן בכל פעם שמצב של ריצה משתנה (נפתחה, הסתיימה,
-- נכשלה, או סומנה כנכשלת כי נתקעה), בלי תלות בסדר הקריאות של מי שכותב את הריצה.
-- הקריאה שבתוך refresh_all נשארת: היא מעדכנת את תאריכי הנתונים (sales_through
-- ודומיהם) גם כשמרעננים ידנית, בלי ריצה.
-- הטריגר רץ בהרשאות מי שעדכן את הריצה (תפקיד השירות), שיש לו כתיבה ל-mart.
create function raw.ingest_runs_refresh_status()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform mart.refresh_data_status();
  return null;
end;
$$;

create trigger ingest_runs_status_insert after insert on raw.ingest_runs
  for each row execute function raw.ingest_runs_refresh_status();
create trigger ingest_runs_status_update after update of status, finished_at on raw.ingest_runs
  for each row when (old.status is distinct from new.status or old.finished_at is distinct from new.finished_at)
  execute function raw.ingest_runs_refresh_status();

revoke execute on function raw.ingest_runs_refresh_status() from public, anon;
grant execute on function raw.ingest_runs_refresh_status() to service_role;

-- יישור חד-פעמי, למקרה שכבר יש ריצות.
select mart.refresh_data_status();

select app.assert_locked_down();
