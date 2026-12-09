-- 0007 · app.settings: הגדרות כלליות
--
-- טבלת מפתח-ערך עם טיפוס מוגדר. זו אינה מקום לנתונים עסקיים: אין עמודת JSON,
-- טקסט מוגבל ל-500 תווים, והמפתח חייב להיות בצורה module.name. במערכת הישנה
-- כל עסקאות סלקום של שנה נשמרו בשורה אחת כאן; האילוצים נועדו למנוע חזרה לזה.

create table app.settings (
  key          text primary key check (key ~ '^[a-z]+(\.[a-z0-9_]+)+$'),
  value_type   text not null check (value_type in ('number', 'text', 'boolean')),
  value_number numeric,
  value_text   text check (char_length(value_text) <= 500),
  value_bool   boolean,
  label        text not null,              -- תיאור בעברית למסך ההגדרות
  unit         text,
  min_value    numeric,
  max_value    numeric,
  read_roles   app.user_role[] not null default '{owner}',  -- מי רשאי לקרוא; כתיבה לבעלים בלבד
  updated_by   uuid,
  updated_at   timestamptz not null default now(),
  constraint settings_value_matches_type check (
    (value_type = 'number'  and value_number is not null and value_text is null and value_bool is null) or
    (value_type = 'text'    and value_text   is not null and value_number is null and value_bool is null) or
    (value_type = 'boolean' and value_bool   is not null and value_number is null and value_text is null)
  ),
  constraint settings_number_in_range check (
    value_number is null
    or ((min_value is null or value_number >= min_value) and (max_value is null or value_number <= max_value))
  )
);
create trigger settings_stamp before insert or update on app.settings
  for each row execute function app.stamp_actor();
create trigger settings_audit after insert or update or delete on app.settings
  for each row execute function app.audit_row_change('key');
alter table app.settings enable row level security;

-- קריאת הגדרה מספרית. רצה בהרשאות הקורא: מי שאינו רשאי לקרוא את המפתח מקבל NULL.
create function app.setting_number(p_key text)
returns numeric
language sql
stable
set search_path = ''
as $$
  select s.value_number from app.settings s where s.key = p_key
$$;

-- קליטות: שלושת הערכים אושרו ב-9/12/2026 (ARCHITECTURE §8).
insert into app.settings (key, value_type, value_number, label, unit, min_value, max_value, read_roles) values
  ('receipts.return_window_days', 'number', 14,   'חלון ההחזרה לספק, בימים מיום הכניסה',       'ימים', 1, 365,   '{owner,buyer}'),
  ('receipts.alert_days_before',  'number', 3,    'כמה ימים לפני סוף החלון להתריע',             'ימים', 0, 60,    '{owner,buyer}'),
  ('receipts.min_unit_cost',      'number', 1000, 'סף עלות יחידה: רק שורות מעליו נכנסות למעקב', '₪',    0, null,  '{owner,buyer}'),
  ('receipts.status_window_days', 'number', 120,  'כמה ימים אחורה מחשבים מצב קליטה',            'ימים', 30, 730,  '{owner,buyer}');

-- רכש: ערכי ברירת המחדל כפי שהיו בקוד הישן (legacy-mapping/03 §3.3). הנחה: נשארים עד שהבעלים משנה.
insert into app.settings (key, value_type, value_number, label, unit, min_value, max_value, read_roles) values
  ('procurement.horizon_days',           'number', 14,   'אופק הזמנה',                            'ימים',    1, 180,  '{owner,buyer}'),
  ('procurement.reorder_days',           'number', 14,   'ימי מלאי שמתחתם מזמינים',               'ימים',    1, 180,  '{owner,buyer}'),
  ('procurement.hot_days',               'number', 7,    'ימי מלאי שמתחתם הפריט "חם"',            'ימים',    1, 60,   '{owner,buyer}'),
  ('procurement.hot_velocity',           'number', 1,    'קצב יומי מינימלי לפריט "חם"',           'יח׳/יום', 0, null, '{owner,buyer}'),
  ('procurement.urgent_velocity',        'number', 0.5,  'קצב יומי שמעליו חוסר הוא דחוף',         'יח׳/יום', 0, null, '{owner,buyer}'),
  ('procurement.overstock_days',         'number', 60,   'ימי מלאי שמעליהם יש עודף',              'ימים',    1, 720,  '{owner,buyer}'),
  ('procurement.dead_days_without_sale', 'number', 180,  'ימים בלי מכירה עד "מלאי שלא זז"',       'ימים',    1, 1095, '{owner,buyer}'),
  ('procurement.dead_velocity',          'number', 0.05, 'קצב יומי שמתחתיו הפריט לא זז',          'יח׳/יום', 0, null, '{owner,buyer}'),
  ('procurement.new_product_grace_days', 'number', 30,   'תקופת חסד לפריט חדש',                   'ימים',    0, 365,  '{owner,buyer}'),
  ('procurement.low_stock_threshold',    'number', 3,    'מלאי נמוך: עד כמה יחידות',              'יח׳',     0, null, '{owner,buyer}');

-- מצפן.
insert into app.settings (key, value_type, value_number, label, unit, min_value, max_value, read_roles) values
  ('dashboard.gross_profit_target_pct', 'number', 13, 'יעד רווח גולמי', '%', 0, 100, '{owner,manager}');
