-- העברת ההיסטוריה (סבב 1) כ-SQL: 03_refresh_mart · מרענן את mart אחרי 02_apply.
--
-- אותה פונקציה שהכלי ב-Node מריץ אחרי --apply ושהצינור הלילי מריץ: mart.refresh_all(since),
-- בקריאה אחת. since הוא התאריך המוקדם ביותר של שורת 'legacy' במכירות או בסיכום היומי
-- (earliestLegacyDate ב-migrate.mjs). אם אין אף שורת 'legacy', אין מה לרענן.
-- לפונקציה אין "עד תאריך" ולכן אי אפשר לחלק אותה למקטעים; מגבלת הזמן מורמת לטרנזקציה הזו בלבד.
-- אפשר להריץ שוב: הריענון מוחק ומחשב מחדש מהתאריך הזה והלאה.
--
-- מקרה קצה: אם ריצה חוזרת של 02_apply מחקה את שורות ה-'legacy' המוקדמות ביותר, התאריך שממנו
-- צריך לרענן מוקדם מהשורה המוקדמת שנשארה. 02_apply מחזיר אותו ב-report.refresh_since; אם הוא
-- מוקדם מה-since שהקובץ הזה מחזיר, להריץ ביד: select mart.refresh_all('<refresh_since>').
-- השורה האחרונה מחזירה שורה אחת עם עמודת result (jsonb): since ופירוט השלבים שהפונקציה החזירה.

begin;
set local statement_timeout = '30min';
select set_config(
         'legacy_migration.refresh',
         (select case
                   when x.since is null then jsonb_build_object('since', null, 'steps', null, 'note', 'no legacy rows; nothing to refresh')
                   else jsonb_build_object('since', x.since, 'steps', mart.refresh_all(x.since))
                 end
          from (select least((select min(s.sale_date) from core.sales_daily s where s.origin = 'legacy'),
                             (select min(r.sale_date) from core.sales_day_reported r where r.origin = 'legacy')) as since) x)::text,
         false) is not null as done;
commit;

select current_setting('legacy_migration.refresh')::jsonb as result;
