-- 0026 · בדיקת הסגירה מכסה גם את הסכמה ingest
--
-- app.assert_locked_down() מ-0018 בדקה את raw, core, mart ו-app. מאז 0020 יש סכמה
-- חשופה חמישית, ingest: ממשק הכתיבה של הצינור, פונקציות בלבד, לתפקיד השירות בלבד.
-- 0020 בודקת אותה פעם אחת, בזמן ההגירה. כאן הבדיקה נכנסת לשומר עצמו, כך שכל הגירה
-- עתידית שמסתיימת ב-select app.assert_locked_down() בודקת גם אותה.
--
-- חמש הבדיקות הקיימות לא השתנו. נוספו ארבע על ingest (6 עד 9). הכלל ב-ingest חמור
-- מבשאר הסכמות: בבדיקה 4 מותר ל-authenticated להריץ פונקציות (כך עובד app); ב-ingest
-- אסור לו גם זה, וגם USAGE על הסכמה.
-- החתימה לא השתנתה, וההרשאות על הפונקציה נשמרות (create or replace).

create or replace function app.assert_locked_down()
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_bad text;
begin
  -- 1. כל טבלה בארבע הסכמות עם RLS מופעל.
  select string_agg(n.nspname || '.' || c.relname, ', ' order by 1) into v_bad
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('raw', 'core', 'mart', 'app')
    and c.relkind in ('r', 'p')
    and not c.relrowsecurity;
  if v_bad is not null then
    raise exception 'tables without row level security: %', v_bad;
  end if;

  -- 2. anon ו-PUBLIC בלי שום הרשאה על טבלה או view.
  select string_agg(distinct g.table_schema || '.' || g.table_name, ', ') into v_bad
  from information_schema.role_table_grants g
  where g.table_schema in ('raw', 'core', 'mart', 'app')
    and g.grantee in ('anon', 'PUBLIC');
  if v_bad is not null then
    raise exception 'anon or PUBLIC has table privileges on: %', v_bad;
  end if;

  -- 3. authenticated בלי שום הרשאה ב-raw, ובלי כתיבה ב-core וב-mart.
  select string_agg(distinct g.table_schema || '.' || g.table_name || ' (' || g.privilege_type || ')', ', ') into v_bad
  from information_schema.role_table_grants g
  where g.grantee = 'authenticated'
    and (g.table_schema = 'raw'
         or (g.table_schema in ('core', 'mart') and g.privilege_type <> 'SELECT'));
  if v_bad is not null then
    raise exception 'authenticated has forbidden privileges: %', v_bad;
  end if;

  -- 4. אף פונקציה אינה ניתנת להרצה על ידי anon או PUBLIC.
  select string_agg(p.oid::regprocedure::text, ', ') into v_bad
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('raw', 'core', 'mart', 'app')
    and (pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
         or exists (select 1 from pg_catalog.aclexplode(coalesce(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
                    where a.grantee = 0 and a.privilege_type = 'EXECUTE'));
  if v_bad is not null then
    raise exception 'functions executable by anon or PUBLIC: %', v_bad;
  end if;

  -- 5. כל פונקציית SECURITY DEFINER עם search_path קבוע.
  select string_agg(p.oid::regprocedure::text, ', ') into v_bad
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('raw', 'core', 'mart', 'app')
    and p.prosecdef
    and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) cfg where cfg like 'search_path=%');
  if v_bad is not null then
    raise exception 'security definer functions without a fixed search_path: %', v_bad;
  end if;

  -- ───────── ingest: פונקציות בלבד, לתפקיד השירות בלבד ─────────
  -- אם הסכמה אינה קיימת אין מה לבדוק (ואין מה שפתוח).
  if not exists (select 1 from pg_catalog.pg_namespace n where n.nspname = 'ingest') then
    return;
  end if;

  -- 6. אין בסכמה טבלה, view, רצף או כל יחס אחר.
  select string_agg(c.relname, ', ' order by c.relname) into v_bad
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'ingest';
  if v_bad is not null then
    raise exception 'schema ingest must hold functions only, found relations: %', v_bad;
  end if;

  -- 7. ל-anon, ל-authenticated ול-PUBLIC אין USAGE (ולא CREATE) על הסכמה.
  if pg_catalog.has_schema_privilege('anon', 'ingest', 'USAGE')
     or pg_catalog.has_schema_privilege('authenticated', 'ingest', 'USAGE')
     or pg_catalog.has_schema_privilege('anon', 'ingest', 'CREATE')
     or pg_catalog.has_schema_privilege('authenticated', 'ingest', 'CREATE')
     or exists (select 1
                from pg_catalog.pg_namespace n,
                     pg_catalog.aclexplode(coalesce(n.nspacl, pg_catalog.acldefault('n', n.nspowner))) a
                where n.nspname = 'ingest' and a.grantee = 0) then
    raise exception 'anon, authenticated or PUBLIC has privileges on schema ingest';
  end if;

  -- 8. אף פונקציה בסכמה אינה ניתנת להרצה על ידי anon, authenticated או PUBLIC.
  select string_agg(p.oid::regprocedure::text, ', ') into v_bad
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'ingest'
    and (pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
         or pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
         or exists (select 1 from pg_catalog.aclexplode(coalesce(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
                    where a.grantee = 0 and a.privilege_type = 'EXECUTE'));
  if v_bad is not null then
    raise exception 'ingest functions executable by anon, authenticated or PUBLIC: %', v_bad;
  end if;

  -- 9. כל פונקציה בסכמה היא SECURITY DEFINER עם search_path ריק.
  select string_agg(p.oid::regprocedure::text, ', ') into v_bad
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'ingest'
    and (not p.prosecdef
         or not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) cfg where cfg = 'search_path=""'));
  if v_bad is not null then
    raise exception 'ingest functions that are not security definer with an empty search_path: %', v_bad;
  end if;
end;
$$;

revoke execute on function app.assert_locked_down() from public, anon, authenticated;
grant execute on function app.assert_locked_down() to service_role;

select app.assert_locked_down();
