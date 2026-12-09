-- 0003 · זהות והרשאה
--
-- התפקיד והסניף נשמרים כאן, ולא ב-metadata של המשתמש (ARCHITECTURE §5.2).
-- כל מדיניות RLS במסד נשענת על ארבע הפונקציות שבסוף הקובץ.

create type app.user_role as enum ('owner', 'manager', 'buyer', 'agent');

create table app.app_users (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  role         app.user_role not null,
  store_id     integer references core.stores(id),
  employee_id  integer unique references core.employees(id),
  display_name text not null check (btrim(display_name) <> ''),
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  created_by   uuid default auth.uid(),
  updated_at   timestamptz not null default now(),
  -- מנהל וסוכן בלי סניף לא היו רואים כלום; עדיף לחסום את ההגדרה השגויה מראש.
  constraint app_users_manager_has_store check (role <> 'manager' or store_id is not null),
  constraint app_users_agent_has_store check (role <> 'agent' or store_id is not null),
  constraint app_users_agent_has_employee check (role <> 'agent' or employee_id is not null)
);
create index app_users_store_idx on app.app_users (store_id);
create trigger app_users_touch before update on app.app_users
  for each row execute function app.touch_updated_at();
alter table app.app_users enable row level security;

comment on table app.app_users is 'מי רשאי להיכנס ובאיזה תפקיד. משתמש שאין לו שורה פעילה כאן לא רואה שום דבר.';

-- אסור להישאר בלי בעלים פעיל: אחרת אף אחד לא יכול לנהל הרשאות.
create function app.guard_last_owner()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.role = 'owner' and old.is_active
     and (tg_op = 'DELETE' or new.role <> 'owner' or not new.is_active)
     and not exists (
       select 1 from app.app_users u
       where u.role = 'owner' and u.is_active and u.user_id <> old.user_id
     )
  then
    raise exception 'cannot remove the last active owner' using errcode = 'P0001';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
create trigger app_users_guard_last_owner before update or delete on app.app_users
  for each row execute function app.guard_last_owner();

-- ───────────────────────── פונקציות העזר להרשאה ─────────────────────────
-- כולן STABLE, SECURITY DEFINER ועם search_path ריק: הן קוראות את app_users גם
-- כשלמשתמש עצמו אין הרשאה לקרוא את הטבלה, ואי אפשר להטעות אותן בסכמה אחרת.
-- במדיניות קוראים להן בתוך (select ...), כדי שיחושבו פעם אחת לשאילתה ולא לכל שורה.

-- בעלים ומנהל חייבים אימות דו-שלבי (ARCHITECTURE §5.1). בלי aal2 ב-JWT הם
-- נחשבים חסרי תפקיד, כלומר לא רואים כלום. זה המקום היחיד שבו הכלל נאכף במסד.
create function app.session_is_trusted(p_role app.user_role)
returns boolean
language sql
stable
set search_path = ''
as $$
  select case
    when p_role in ('owner', 'manager')
      then coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2'
    else true
  end
$$;

-- השם current_user_role ולא current_role: המילה CURRENT_ROLE שמורה ב-SQL,
-- ופונקציה בשם הזה הייתה דורשת מירכאות בכל קריאה.
create function app.current_user_role()
returns app.user_role
language sql
stable
security definer
set search_path = ''
as $$
  select u.role
  from app.app_users u
  where u.user_id = (select auth.uid())
    and u.is_active
    and app.session_is_trusted(u.role)
$$;

create function app.current_store_id()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select u.store_id
  from app.app_users u
  where u.user_id = (select auth.uid())
    and u.is_active
    and app.session_is_trusted(u.role)
$$;

create function app.current_employee_id()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select u.employee_id
  from app.app_users u
  where u.user_id = (select auth.uid())
    and u.is_active
    and app.session_is_trusted(u.role)
$$;

create function app.has_role(variadic p_roles app.user_role[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(app.current_user_role() = any (p_roles), false)
$$;

create function app.is_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(app.current_user_role() = 'owner', false)
$$;

-- טריגר כללי לטבלאות app: חותם מי יצר ומי עדכן לפי ה-JWT, ולא לפי מה שהלקוח שלח.
-- כשאין משתמש (תפקיד השירות, סקריפט העברה) הערך שנשלח נשמר כמו שהוא.
create function app.stamp_actor()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row jsonb := to_jsonb(new);
begin
  if tg_op = 'INSERT' then
    if v_uid is not null and v_row ? 'created_by' then
      new.created_by := v_uid;
    end if;
  else
    if v_row ? 'created_by' then
      new.created_by := old.created_by;
    end if;
    if v_row ? 'updated_at' then
      new.updated_at := now();
    end if;
  end if;
  if v_uid is not null and v_row ? 'updated_by' then
    new.updated_by := v_uid;
  end if;
  return new;
end;
$$;
