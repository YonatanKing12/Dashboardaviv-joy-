/**
 * נתוני הבדיקה של הבדיקות מול Postgres (migrate.pg.test.mjs, sql/sql-port.pg.test.mjs).
 * הכול מומצא: אין כאן שום שורה, שם או מספר מהמסד האמיתי.
 */

// המסד הישן בקטן: אותם שמות טבלאות ועמודות של סכמת public הישנה.
export const LEGACY_SCHEMA = `
  create table public.warehouses_config (id integer primary key, name text not null, type text not null default 'physical',
    status text not null default 'active', inventory_type text not null default 'main');
  create table public.agents (id serial primary key, comax_id text not null, full_name text not null, branch_id integer,
    is_active boolean, hire_date date, role text not null default 'agent', hourly_rate numeric, payroll_base numeric);
  create table public.products (id serial primary key, comax_id text not null, name text not null, current_cost numeric);
  create table public.item_daily_sales (id bigserial primary key, product_comax_id text not null, product_name text,
    warehouse_id integer, warehouse_name text, sale_date date not null, qty numeric not null, avg_price numeric,
    total_amount numeric not null, source text, unique (product_comax_id, warehouse_id, sale_date));
  create table public.daily_sales (sale_date date primary key, total_revenue numeric not null, total_profit numeric not null,
    qty numeric, source text);

  insert into public.warehouses_config (id, name) values (1, 'שם ישן א'), (3, 'שם ישן ב'), (9, 'אונליין ישן');
  insert into public.agents (comax_id, full_name, is_active, hire_date, role, hourly_rate) values
    ('11', 'עובד בדיקה קיים', true, null, 'agent', 40),
    ('12', 'עובד בדיקה חדש', false, '2025-03-01', 'manager', 45),
    ('12', 'עובד בדיקה כפול', true, null, 'agent', null);
  insert into public.products (comax_id, name, current_cost) values
    ('A100', 'פריט א', 10), ('1002', 'פריט ב', 20), ('ZZZ9', 'פריט היסטורי', 5), ('NOSALE', 'פריט בלי מכירות', 1);
  insert into public.item_daily_sales (product_comax_id, product_name, warehouse_id, sale_date, qty, total_amount, source) values
    ('A100', 'פריט א',          1,         '2026-06-10', 2,  200.00, 'komax-29sep2026'),
    ('ZZZ9', 'פריט היסטורי',    3,         '2026-06-11', 1,   50.50, 'komax-29sep2026'),
    ('X1',   'זבל',             347540008, '2026-06-12', 4,  999.00, 'komax-10627-2026-09-17'),
    ('1001', 'פריט א',          3,         '2026-09-20', 1,  100.00, null),
    ('A100', 'פריט א',          1,         '2026-09-20', 1,  100.00, 'komax-29sep2026'),
    ('5555', 'פריט לא ב-Prt',   7,         '2026-09-21', -1, -30.00, null),
    ('1002', 'פריט ב',          12,        '2026-09-22', 1,   20.00, null),
    ('DUP',  'קוד כפול',        1,         '2026-06-13', 1,   10.00, 'komax-29sep2026'),
    ('A100', 'פריט א',          1,         '1899-12-30', 1,    5.00, 'komax-29sep2026'),
    ('A100', 'פריט א',          1,         '2026-10-05', 3,  300.00, 'komax-29sep2026'),
    ('A100', 'פריט א',          9,         '2026-07-01', 1,  110.00, 'komax-29sep2026'),
    ('B200', 'פריט ב',          null,      '2026-07-02', 1,   25.00, 'komax-29sep2026'),
    -- ── מקור אחד ליום (7.1 סעיף 5). בכל יום כאן יש כמה מקורות, ועובר רק העדיף ──
    -- SFTP מול komax, מוצרים שונים: עוברת רק שורת ה-SFTP
    ('1001', 'פריט א',          3,         '2026-03-02', 1,  100.00, null),
    ('B200', 'פריט ב',          1,         '2026-03-02', 5,  500.00, 'komax-29sep2026'),
    -- שלוש אצוות komax באותו יום: 29sep גוברת על 6jun ועל 10627
    ('A100', 'פריט א',          1,         '2026-03-03', 2,  220.00, 'komax-29sep2026'),
    ('A100', 'פריט א',          3,         '2026-03-03', 2,  220.00, 'komax-6jun2026'),
    ('B200', 'פריט ב',          1,         '2026-03-03', 9,  900.00, 'komax-10627-2026-09-17'),
    -- 6jun גוברת על 10627
    ('B200', 'פריט ב',          3,         '2026-03-04', 1,   21.00, 'komax-6jun2026'),
    ('B200', 'פריט ב',          1,         '2026-03-04', 1,   21.50, 'komax-10627-2026-09-17'),
    -- כל השורות של האצווה העדיפה במחסן לא מזוהה: היום נשאר ריק ולא מתמלא מהאצווה שנדחתה,
    -- והמוצר שרק האצווה שנדחתה צריכה (LOSER1) לא נוצר
    ('A100', 'פריט א',          777,       '2026-03-05', 1,  100.00, 'komax-29sep2026'),
    ('A100', 'פריט א',          1,         '2026-03-05', 1,  100.00, 'komax-6jun2026'),
    ('LOSER1', 'מוצר של אצווה שנדחתה', 1,  '2026-03-05', 1,   33.00, 'komax-6jun2026'),
    -- מקור שאינו ברשימה מול מקור רשום: הרשום גובר
    ('A100', 'פריט א',          1,         '2026-03-06', 7,   70.00, 'komax-2jun2026'),
    ('B200', 'פריט ב',          1,         '2026-03-06', 1,   20.00, 'komax-10627-2026-09-17'),
    -- שני מקורות שאינם ברשימה: מכריע סדר הבתים של השם ('Z' לפני 'a'), לא סדר מילוני
    ('A100', 'פריט א',          1,         '2026-03-07', 1,   11.00, 'abatch'),
    ('B200', 'פריט ב',          1,         '2026-03-07', 1,   12.00, 'Zbatch'),
    -- תאריך לא תקין עם שני מקורות: שתי השורות נשארות "תאריך לא תקין", והיום לא נספר כיום עם כמה מקורות
    ('1001', 'פריט א',          3,         '1899-12-30', 1,    6.00, null);
  insert into public.daily_sales (sale_date, total_revenue, total_profit, qty, source) values
    ('2026-03-03',  220.00,  60.00, 2, 'excel-upload'),
    ('2026-06-10', 1000.00, 300.00, 5, 'excel-upload'),
    ('2026-09-20',  500.00,   0.00, 2, 'sftp:comax-dailysales'),
    ('1899-12-30',    9.00,   1.00, 1, 'excel-upload'),
    ('2026-10-05',  700.00,  70.00, 3, 'excel-upload');
`;

// המצב של המסד החדש אחרי שהצינור של קומקס כבר רץ ובעל המערכת כבר סיווג.
export const TARGET_SEED = `
  insert into core.stores (id, comax_code, comax_store_id, name, kind, counts_in_inventory)
    values (901, 1, 3, 'סניף א', 'branch', true), (902, 3, 7, 'סניף ב', 'unclassified', false);
  insert into core.products (id, comax_item_id, item_code, name) values
    (9001, 1001, 'A100', 'פריט א מקומקס'), (9002, 1002, 'B200', 'פריט ב מקומקס'),
    (9003, 1003, 'DUP', 'כפול 1'), (9004, 1004, 'DUP', 'כפול 2');
  insert into core.employees (id, comax_agent_id, comax_agent_code, full_name, job_role, store_id)
    values (801, 77, '11', 'שם שבעל המערכת קבע', 'manager', 901);
  insert into core.sales_daily (sale_date, store_id, product_id, qty, revenue, cost, cost_kind, origin)
    values ('2026-10-05', 901, 9001, 3, 310.00, 150.00, 'moving_avg', 'sftp');
  insert into core.sales_day_reported (sale_date, revenue, profit, qty, origin) values ('2026-10-05', 705.00, 71.00, 3, 'comax_report');
`;

/**
 * הרחבה לבדיקת השקילות של תרגום ה-SQL (sql/sql-port.pg.test.mjs): שורות שמפעילות כל סיבת
 * דילוג וכל כלל הכרעה ב-mapping.mjs. כדי להגיע לנתיבים שהאילוצים של הטבלאות הבסיסיות חוסמים
 * (מספר מחסן שאינו שלם, כמות חסרה), כמה עמודות מורחבות כאן ל-numeric ומאבדות NOT NULL.
 */
export const LEGACY_EXTENSION = `
  alter table public.warehouses_config drop constraint warehouses_config_pkey;
  alter table public.warehouses_config alter column id type numeric;
  alter table public.item_daily_sales alter column warehouse_id type numeric;
  alter table public.item_daily_sales alter column qty drop not null;
  alter table public.item_daily_sales alter column total_amount drop not null;

  insert into public.warehouses_config (id, name) values
    (2.5, 'חצי מחסן'),                 -- store_no_code
    (20, '  '),                         -- store_no_name
    (21, 'מחסן כפול'), (21.0, 'מחסן כפול שני'),   -- השני: כבר רשום
    (22, ' '), (22.0, 'מחסן אחרי ריק'),          -- הראשון בלי שם, השני נוצר
    (23, E'\\t מחסן עם רווחים ' || chr(160));

  insert into public.agents (comax_id, full_name, is_active, hire_date) values
    ('  ', 'עובד בדיקה בלי קוד', true, null),
    ('14', '  ', true, null),
    (' 13 ', 'עובד בדיקה עם רווחים בקוד', true, null),
    ('15', ' עובד בדיקה בלי סימון פעיל ', null, '2010-05-05'),
    ('16', 'עובד בדיקה מתחילת 2015', true, '2015-01-01');

  insert into public.products (comax_id, name) values
    ('  ', 'פריט בלי מזהה'), ('DUP', 'כפול ישן'), ('FALL', 'שם מהקטלוג הישן'), ('FALL ', 'שם שני מהקטלוג'),
    ('OLD1', 'היסטורי ישן'), ('MIX', 'מעורב ישן'), ('06666', 'אפס מוביל ישן'), ('BLNK2', '  ');

  insert into public.item_daily_sales (product_comax_id, product_name, warehouse_id, sale_date, qty, total_amount, source) values
    -- פתרון מוצר לפי קוד מוצג: היסטורי קיים; מוצר Prt גובר על היסטורי; קוד עם רווחים; שלוש שורות לאותו מפתח
    ('OLD1', 'היסטורי',        1, '2026-06-14', 2,       20.00,  'komax-29sep2026'),
    ('MIX',  'מעורב',          1, '2026-06-14', 1,       15.00,  'komax-29sep2026'),
    (' TRM', 'רווחים א',       3, '2026-06-15', 0.1,     10.005, 'komax-29sep2026'),
    ('TRM ', 'רווחים ב',       3, '2026-06-15', 0.2,     20.005, 'komax-29sep2026'),
    ('TRM',  'רווחים ג',       3, '2026-06-15', 0.3,     0.005,  ' komax-29sep2026 '),
    -- מזהה פנימי עם אפס מוביל: שני מפתחות, מוצר אחד, שורת יעד אחת
    ('06666', 'אפס מוביל א',   7, '2026-08-01', 1,       10.00,  null),
    ('6666',  'אפס מוביל ב',   7, '2026-08-01', 2,       20.00,  null),
    -- bad_product_id
    ('ABC',        'לא ספרות', 7, '2026-08-02', 1,        5.00,  null),
    ('1234567890', 'ארוך מדי', 7, '2026-08-02', 1,        5.00,  null),
    ('  ',         'קוד ריק',  1, '2026-08-09', 1,        5.00,  'komax-29sep2026'),   -- יום משלו: ב-2/8 יש SFTP
    ('   ',        'מזהה ריק', 7, '2026-08-02', 1,        5.00,  null),
    -- bad_number
    ('A100', 'פריט א',         1, '2025-11-03', 'NaN',    0.00,  'komax-29sep2026'),   -- NaN בסכום החודשי של הישן
    ('A100', 'פריט א',         3, '2026-08-03', 1,        1000000000000, 'komax-29sep2026'),
    ('A100', 'פריט א',         9, '2026-08-03', null,     5.00,  'komax-29sep2026'),
    ('B200', 'פריט ב',         1, '2026-08-03', 100000000000, 1.00, 'komax-29sep2026'),
    ('B200', 'פריט ב',         3, '2025-04-03', 'Infinity', 1.00, 'komax-29sep2026'),
    ('B200', 'פריט ב',         9, '2026-08-03', 1,        null,  'komax-29sep2026'),
    -- עיגול כמו ב-JavaScript (חצי כלפי מעלה, גם בשלילי)
    ('A100', 'פריט א',         1, '2026-08-04', -0.0005, -1.005, 'komax-29sep2026'),
    ('A100', 'פריט א',         3, '2026-08-04', 0.0005,   1.005, 'komax-29sep2026'),
    ('B200', 'פריט ב',         1, '2026-08-04', 2.5555,   2.675, 'komax-29sep2026'),
    ('B200', 'פריט ב',         3, '2026-08-04', -2.5555, -2.675, 'komax-29sep2026'),
    -- שם של מוצר חדש: התאריך האחרון גובר; באותו תאריך השורה המאוחרת; שם ריק לא נחשב
    ('NEWC', 'שם אחרון א',     1, '2026-05-20', 1,       10.00,  'komax-29sep2026'),
    ('NEWC', 'שם ישן',         1, '2026-05-01', 1,       10.00,  'komax-29sep2026'),
    ('NEWC', 'שם אחרון ב',     3, '2026-05-20', 1,       10.00,  'komax-29sep2026'),
    ('NEWC', '  ',             9, '2026-05-25', 1,       10.00,  'komax-29sep2026'),
    ('FALL', '',               1, '2026-05-02', 1,        7.00,  'komax-29sep2026'),
    ('KEYONLY', null,          1, '2026-05-03', 1,        8.00,  'komax-29sep2026'),
    ('BLNK1', null,            1, '2026-05-04', 1,        9.00,  'komax-29sep2026'),
    ('BLNK1', 'שם מוקדם',      3, '2026-05-01', 1,        9.00,  'komax-29sep2026'),
    ('BLNK2', null,            1, '2026-05-05', 1,        9.50,  'komax-29sep2026'),
    -- מוצר נוצר גם לשורה ביום ששייך לצינור; השורה עצמה מדולגת
    ('PIPE1', 'מוצר ביום של הצינור', 1, '2026-10-05', 1, 10.00,  'komax-29sep2026'),
    -- מחסן: לא שלם; מספר פנימי בשורת komax; קוד קומקס בשורת SFTP (לא מנסים את המרחב השני)
    ('A100', 'פריט א',         1.5, '2026-08-05', 1,     10.00,  'komax-29sep2026'),
    ('A100', 'פריט א',         7,   '2026-08-05', 1,     10.00,  'komax-29sep2026'),
    ('1001', 'פריט א',         9,   '2026-08-08', 1,     10.00,  null),                -- יום משלו: ב-5/8 יש komax
    -- source של רווחים בלבד הוא SFTP
    ('1002', 'פריט ב',         3, '2026-08-06', 1,       10.00,  '   '),
    -- שורת SFTP גוברת על שתי שורות komax לאותו מפתח (היום: כי SFTP הוא המקור העדיף של היום)
    ('1002', 'פריט ב',         3, '2026-08-07', 1,       10.00,  null),
    ('B200', 'פריט ב',         1, '2026-08-07', 1,       10.00,  'komax-29sep2026'),
    ('B200 ', 'פריט ב',        1, '2026-08-07', 2,       20.00,  'komax-other'),
    -- גבול התאריך, ומחסנים שנוצרו בריצה הזו; די חודשים כדי לחתוך את "12 החודשים האחרונים"
    ('A100', 'פריט א',         1,  '2014-12-31', 1,      10.00,  'komax-29sep2026'),
    ('A100', 'פריט א',         1,  '2015-01-01', 1,      10.00,  'komax-29sep2026'),
    ('A100', 'פריט א',         23, '2025-05-10', 1,      11.00,  'komax-29sep2026'),
    ('A100', 'פריט א',         22, '2025-06-10', 1,      12.00,  'komax-29sep2026'),
    ('A100', 'פריט א',         21, '2025-07-10', 1,      13.00,  'komax-29sep2026'),
    ('A100', 'פריט א',         20, '2025-07-11', 1,      13.50,  'komax-29sep2026'),
    ('A100', 'פריט א',         1,  '2025-08-10', 1,      14.00,  'komax-29sep2026'),
    ('A100', 'פריט א',         1,  '2025-09-10', 1,      15.00,  'komax-29sep2026'),
    ('A100', 'פריט א',         1,  '2025-10-10', 1,      16.00,  'komax-29sep2026');

  insert into public.daily_sales (sale_date, total_revenue, total_profit, qty, source) values
    ('2026-08-01', 'NaN',          1.00,    1,      'excel-upload'),
    ('2026-08-02', 1000000000000,  1.00,    1,      'excel-upload'),
    ('2026-08-03', 100.005,        'NaN',   null,   ''),
    ('2026-08-04', -1.005,         -0.125,  0.0005, '  sftp:comax-dailysales '),
    ('2026-08-05', 10.00,          2.675,   1.0005, 'SFTP:upper'),
    ('2014-12-31', 5.00,           1.00,    1,      'excel-upload'),
    ('2015-01-01', 5.00,           -1.005,  1,      null);
`;

/** תוספת למסד החדש: מוצרים שמפעילים את כללי הקוד המוצג, ושורות 'legacy' מריצה קודמת. */
export const TARGET_EXTENSION = `
  insert into core.products (id, comax_item_id, item_code, name) values
    (9010, 1010, 'MIX', 'מעורב מקומקס'), (9011, null, 'MIX', 'מעורב היסטורי'),
    (9012, 1012, ' TRM ', 'קוד עם רווחים'), (9013, null, 'OLD1', 'היסטורי קיים');
  insert into core.employees (id, comax_agent_code, full_name) values (802, ' 13 ', 'שם קיים לקוד עם רווחים');
  insert into core.sales_daily (sale_date, store_id, product_id, qty, revenue, cost, cost_kind, origin, updated_at) values
    ('2024-01-15', 901, 9001, 1, 10.00, null, null, 'legacy', '2026-01-01 00:00:00+00'),          -- כבר לא בתוכנית: נמחקת
    ('2026-06-10', 901, 9001, 2, 200.00, 5.00, 'reported', 'legacy', '2026-01-01 00:00:00+00'),   -- עלות: מתעדכנת
    ('2026-09-20', 901, 9001, 1, 100.00, null, null, 'legacy', '2026-01-01 00:00:00+00');         -- זהה: לא נוגעים
  insert into core.sales_day_reported (sale_date, revenue, profit, qty, origin, source_ref, updated_at) values
    ('2024-01-15', 5.00, null, null, 'legacy', null, '2026-01-01 00:00:00+00'),
    ('2026-06-10', 1000.00, 300.00, 5, 'legacy', 'excel-upload', '2026-01-01 00:00:00+00'),
    ('2026-09-20', 400.00, 3.00, 2, 'legacy', 'old', '2026-01-01 00:00:00+00');
`;
