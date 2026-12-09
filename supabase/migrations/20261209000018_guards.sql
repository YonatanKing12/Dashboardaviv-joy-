-- 0018 · בדיקות סגירה
--
-- ההגירה נכשלת אם משהו נשאר פתוח. כישלון בהגדרה חוסם, לא פותח (ARCHITECTURE §2).
-- כל הגירה עתידית שמוסיפה טבלה צריכה להסתיים באותה בדיקה: select app.assert_locked_down();

create function app.assert_locked_down()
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
end;
$$;

revoke execute on function app.assert_locked_down() from public, anon, authenticated;
grant execute on function app.assert_locked_down() to service_role;

select app.assert_locked_down();
