-- 0001 · סכמות ופונקציות בסיס
--
-- ארבע סכמות (ARCHITECTURE §6.1):
--   raw   הקבצים מקומקס כפי שהגיעו. נכתב רק על ידי תפקיד השירות. לא נחשף ל-API.
--   core  ישויות נקיות. נכתב רק על ידי תפקיד השירות. לא נחשף ל-API.
--   mart  טבלאות סיכום למסכים. נכתב רק על ידי mart.refresh_all(). נחשף ל-API לקריאה.
--   app   מה שמשתמשים מקלידים. נחשף ל-API, כל טבלה עם RLS לפי תפקיד.
--
-- חשיפה ל-API של Supabase: רק app ו-mart (supabase/config.toml, ובפרויקט המתארח:
-- Settings → API → Exposed schemas). הסכמה public נשארת ריקה ואינה בשימוש.
-- אין צורך בהרחבות: gen_random_uuid() מובנה ב-Postgres 13 ומעלה.

create schema if not exists raw;
create schema if not exists core;
create schema if not exists mart;
create schema if not exists app;

-- ברירת המחדל: אין גישה. ההרשאות ניתנות במפורש בקובץ 0017.
revoke all on schema raw, core, mart, app from public;
revoke all on schema raw, core, mart, app from anon, authenticated;

-- "היום" לפי שעון ישראל. השרת רץ ב-UTC, והעסק סוגר יום לפי ישראל.
create function app.today()
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'Asia/Jerusalem')::date
$$;

-- טריגר כללי: מעדכן updated_at בכל עדכון.
create function app.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
