-- Phase 3: Flat and resident management helpers & password reset audit action

-- 1. Allow PASSWORD_RESET action in public.audit_log.
do $$
declare
  v_constraint_name text;
begin
  select c.conname into v_constraint_name
  from pg_constraint c
  join pg_class t on t.oid = c.conrelid
  join pg_namespace n on n.oid = t.relnamespace
  where n.nspname = 'public'
    and t.relname = 'audit_log'
    and c.contype = 'c'
    and pg_get_constraintdef(c.oid) like '%action%';

  if v_constraint_name is not null then
    execute format('alter table public.audit_log drop constraint %I', v_constraint_name);
  end if;
end;
$$;

alter table public.audit_log
  add constraint audit_log_action_check
  check (action in ('INSERT', 'UPDATE', 'DELETE', 'PASSWORD_RESET'));

-- 2. Atomic helper to create a resident profile and residency row together.
--    If either insert fails, Postgres rolls back both rows so the server action
--    can delete the newly created Auth user with no orphaned records left behind.
create or replace function public.assign_resident_records(
  p_user_id uuid,
  p_flat_id uuid,
  p_full_name text,
  p_mobile text,
  p_email text,
  p_relation text,
  p_from_date date
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_is_active boolean;
  v_has_current boolean;
  v_residency_id uuid;
begin
  -- Lock the flat row to serialize concurrent assignments to the same flat.
  select is_active
  into v_is_active
  from public.flats
  where id = p_flat_id
  for update;

  if not found then
    raise exception 'Flat not found.' using errcode = 'P0002';
  end if;

  if not v_is_active then
    raise exception 'Cannot assign a resident to an inactive flat.' using errcode = '22023';
  end if;

  select exists (
    select 1
    from public.flat_residents
    where flat_id = p_flat_id
      and to_date is null
  ) into v_has_current;

  if v_has_current then
    raise exception 'This flat already has a current resident.' using errcode = '23505';
  end if;

  insert into public.profiles (
    id,
    full_name,
    mobile,
    email,
    role,
    is_active,
    must_change_password
  ) values (
    p_user_id,
    btrim(p_full_name),
    nullif(btrim(coalesce(p_mobile, '')), ''),
    nullif(btrim(coalesce(p_email, '')), ''),
    'member',
    true,
    true
  );

  insert into public.flat_residents (
    flat_id,
    profile_id,
    relation,
    from_date,
    to_date
  ) values (
    p_flat_id,
    p_user_id,
    p_relation,
    p_from_date,
    null
  )
  returning id into v_residency_id;

  return jsonb_build_object(
    'profile_id', p_user_id,
    'residency_id', v_residency_id
  );
end;
$$;

revoke all on function public.assign_resident_records(
  uuid, uuid, text, text, text, text, date
) from public, anon, authenticated;

grant execute on function public.assign_resident_records(
  uuid, uuid, text, text, text, text, date
) to service_role;
