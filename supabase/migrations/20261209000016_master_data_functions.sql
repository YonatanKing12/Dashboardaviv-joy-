-- 0016 · עריכת ישויות אב ממסך ההגדרות
--
-- core נכתב רק על ידי תפקיד השירות. מסך ההגדרות צריך בכל זאת לערוך שני דברים
-- שהבעלים קובע ולא קומקס: סיווג מחסן, ושיוך עובד. במקום לפתוח את הטבלאות
-- לכתיבה, יש שתי פונקציות: לבעלים בלבד, מעדכנות רק את העמודות האלה, ורושמות ביומן.

create function app.set_store_config(
  p_store_id            integer,
  p_kind                text,
  p_counts_in_inventory boolean,
  p_is_sales_point      boolean,
  p_parent_store_id     integer default null,
  p_short_name          text default null,
  p_display_order       integer default null,
  p_is_active           boolean default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before jsonb;
  v_after  jsonb;
begin
  if not (select app.is_owner()) then
    raise exception 'only the owner may change store configuration' using errcode = '42501';
  end if;

  select to_jsonb(s) into v_before from core.stores s where s.id = p_store_id for update;
  if v_before is null then
    raise exception 'store % not found', p_store_id;
  end if;

  update core.stores s
  set kind                = p_kind,
      counts_in_inventory = p_counts_in_inventory,
      is_sales_point      = p_is_sales_point,
      parent_store_id     = p_parent_store_id,
      short_name          = coalesce(p_short_name, s.short_name),
      display_order       = coalesce(p_display_order, s.display_order),
      is_active           = coalesce(p_is_active, s.is_active)
  where s.id = p_store_id
  returning to_jsonb(s) into v_after;

  insert into app.audit_log (actor_id, actor_role, action, entity, entity_id, before_data, after_data)
  values ((select auth.uid()), 'owner', 'UPDATE', 'core.stores', p_store_id::text, v_before, v_after);
end;
$$;

-- p_employee_id ריק = עובד חדש שאינו סוכן בקומקס (מנקה, נהג...). לעובד שמקורו
-- בקומקס השם נשאר כפי שהגיע מקומקס.
create function app.save_employee(
  p_employee_id integer,
  p_full_name   text,
  p_job_role    text,
  p_store_id    integer,
  p_is_active   boolean default true,
  p_hired_on    date default null,
  p_left_on     date default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id     integer;
  v_before jsonb;
  v_after  jsonb;
begin
  if not (select app.is_owner()) then
    raise exception 'only the owner may change employees' using errcode = '42501';
  end if;

  if p_employee_id is null then
    insert into core.employees as e (full_name, job_role, store_id, is_active, origin, hired_on, left_on)
    values (p_full_name, p_job_role, p_store_id, p_is_active, 'manual', p_hired_on, p_left_on)
    returning e.id, to_jsonb(e) into v_id, v_after;
  else
    select to_jsonb(e) into v_before from core.employees e where e.id = p_employee_id for update;
    if v_before is null then
      raise exception 'employee % not found', p_employee_id;
    end if;
    update core.employees e
    set full_name = case when e.origin = 'manual' then p_full_name else e.full_name end,
        job_role  = p_job_role,
        store_id  = p_store_id,
        is_active = p_is_active,
        hired_on  = p_hired_on,
        left_on   = p_left_on
    where e.id = p_employee_id
    returning e.id, to_jsonb(e) into v_id, v_after;
  end if;

  insert into app.audit_log (actor_id, actor_role, action, entity, entity_id, before_data, after_data)
  values ((select auth.uid()), 'owner', case when p_employee_id is null then 'INSERT' else 'UPDATE' end,
          'core.employees', v_id::text, v_before, v_after);
  return v_id;
end;
$$;
