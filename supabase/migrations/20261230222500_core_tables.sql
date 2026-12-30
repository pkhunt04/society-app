-- Phase 1 (part 1): Core tables, constraints, and triggers
-- No preset data, default flat counts, or default maintenance amounts.

-- 1. society_settings (single row, no preset values)
create table public.society_settings (
  id integer primary key default 1 check (id = 1),
  name text not null check (btrim(name) <> ''),
  due_day smallint not null check (due_day between 1 and 28),
  opening_cash numeric(12,2) not null check (opening_cash >= 0),
  opening_bank numeric(12,2) not null check (opening_bank >= 0),
  opening_date date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. profiles (one row per login user; no hard deletes)
create table public.profiles (
  id uuid primary key references auth.users(id) on delete restrict,
  full_name text not null check (btrim(full_name) <> ''),
  mobile text,
  email text,
  role text not null default 'member' check (role in ('admin', 'member')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. flats (no default monthly_amount; no hard deletes)
create table public.flats (
  id uuid primary key default gen_random_uuid(),
  flat_number text not null unique check (btrim(flat_number) <> ''),
  monthly_amount numeric(12,2) not null check (monthly_amount > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Prevent duplicate flat numbers differing only by letter case or outer spaces (e.g. 'A-101' vs 'a-101').
create unique index flats_flat_number_normalized_idx
  on public.flats (lower(btrim(flat_number)));

-- 4. flat_residents (history of owners/tenants per flat)
create table public.flat_residents (
  id uuid primary key default gen_random_uuid(),
  flat_id uuid not null references public.flats(id) on delete restrict,
  profile_id uuid not null references public.profiles(id) on delete restrict,
  relation text not null check (relation in ('owner', 'tenant')),
  from_date date not null,
  to_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (to_date is null or to_date >= from_date)
);

-- Only one current resident login (to_date IS NULL) per flat.
create unique index flat_residents_one_current_per_flat_idx
  on public.flat_residents (flat_id)
  where to_date is null;

create index flat_residents_profile_id_idx
  on public.flat_residents (profile_id);

-- 5. audit_log (append-only via triggers; read-only to admins)
create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  table_name text not null,
  record_id text not null,
  action text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  actor_id uuid,
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz not null default now()
);

create index audit_log_table_record_idx
  on public.audit_log (table_name, record_id);

create index audit_log_created_at_idx
  on public.audit_log (created_at desc);

-- Keep updated_at current on row changes.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger society_settings_set_updated_at
  before update on public.society_settings
  for each row execute function public.set_updated_at();

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

create trigger flats_set_updated_at
  before update on public.flats
  for each row execute function public.set_updated_at();

create trigger flat_residents_set_updated_at
  before update on public.flat_residents
  for each row execute function public.set_updated_at();

-- Block hard deletes on flats and profiles; deactivate them instead.
create or replace function public.prevent_hard_delete()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'Hard delete is not allowed on %. Deactivate instead.', tg_table_name;
end;
$$;

create trigger flats_prevent_hard_delete
  before delete on public.flats
  for each row execute function public.prevent_hard_delete();

create trigger profiles_prevent_hard_delete
  before delete on public.profiles
  for each row execute function public.prevent_hard_delete();

-- Automatically record changes in audit_log.
-- Runs as SECURITY DEFINER so app users never need INSERT permission on audit_log.
create or replace function public.write_audit_log()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_record_id text;
  v_old_data jsonb;
  v_new_data jsonb;
begin
  if tg_op = 'INSERT' then
    v_record_id := new.id::text;
    v_old_data := null;
    v_new_data := to_jsonb(new);
  elsif tg_op = 'UPDATE' then
    v_record_id := new.id::text;
    v_old_data := to_jsonb(old);
    v_new_data := to_jsonb(new);
  elsif tg_op = 'DELETE' then
    v_record_id := old.id::text;
    v_old_data := to_jsonb(old);
    v_new_data := null;
  end if;

  insert into public.audit_log (
    table_name,
    record_id,
    action,
    actor_id,
    old_data,
    new_data
  ) values (
    tg_table_name,
    v_record_id,
    tg_op,
    auth.uid(),
    v_old_data,
    v_new_data
  );

  if tg_op = 'DELETE' then
    return old;
  end if;

  return new;
end;
$$;

revoke all on function public.write_audit_log() from public, anon, authenticated;

create trigger society_settings_audit
  after insert or update or delete on public.society_settings
  for each row execute function public.write_audit_log();

create trigger profiles_audit
  after insert or update or delete on public.profiles
  for each row execute function public.write_audit_log();

create trigger flats_audit
  after insert or update or delete on public.flats
  for each row execute function public.write_audit_log();

create trigger flat_residents_audit
  after insert or update or delete on public.flat_residents
  for each row execute function public.write_audit_log();
