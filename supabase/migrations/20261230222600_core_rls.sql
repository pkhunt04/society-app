-- Phase 1 (part 1): Helper functions, privileges, and Row Level Security

-- Security definer helpers with a fixed search_path so policies do not recurse on profiles.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'
      and is_active = true
  );
$$;

create or replace function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and is_active = true
  );
$$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

revoke all on function public.is_active_user() from public, anon;
grant execute on function public.is_active_user() to authenticated;

-- Defense in depth: prevent non-admin app users from changing profile id, role, or active status.
-- Allows direct database admin changes (when auth.uid() is NULL, e.g. SQL Editor bootstrapping).
create or replace function public.protect_profile_admin_fields()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.id is distinct from old.id
      or new.role is distinct from old.role
      or new.is_active is distinct from old.is_active
    then
      raise exception 'Only an active admin can change profile id, role, or active status.';
    end if;
  end if;

  return new;
end;
$$;

create trigger profiles_protect_admin_fields
  before update on public.profiles
  for each row execute function public.protect_profile_admin_fields();

-- Lock down table privileges before applying RLS policies.
-- Logged-out visitors (anon) get no access.
-- App users (authenticated) get no DELETE access on any table, and read-only on audit_log.
revoke all on public.society_settings from public, anon, authenticated;
revoke all on public.profiles from public, anon, authenticated;
revoke all on public.flats from public, anon, authenticated;
revoke all on public.flat_residents from public, anon, authenticated;
revoke all on public.audit_log from public, anon, authenticated;

grant select, insert, update on public.society_settings to authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update on public.flats to authenticated;
grant select, insert, update on public.flat_residents to authenticated;
grant select on public.audit_log to authenticated;

-- Enable Row Level Security on every table.
alter table public.society_settings enable row level security;
alter table public.profiles enable row level security;
alter table public.flats enable row level security;
alter table public.flat_residents enable row level security;
alter table public.audit_log enable row level security;

-- society_settings: only active admins can read or manage.
create policy society_settings_select_admin
  on public.society_settings
  for select
  to authenticated
  using (public.is_admin());

create policy society_settings_insert_admin
  on public.society_settings
  for insert
  to authenticated
  with check (public.is_admin());

create policy society_settings_update_admin
  on public.society_settings
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- profiles:
-- - Active admins can read, insert, and update profiles.
-- - Active members can read only their own profile (no self-update policy).
-- - Inactive users and logged-out visitors can read nothing.
create policy profiles_select_admin_or_self
  on public.profiles
  for select
  to authenticated
  using (public.is_admin() or (id = auth.uid() and is_active = true));

create policy profiles_insert_admin
  on public.profiles
  for insert
  to authenticated
  with check (public.is_admin());

create policy profiles_update_admin
  on public.profiles
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- flats:
-- - Active admins can read, insert, and update flats.
-- - Active members can read only their current flat (to_date is null).
-- - Inactive users and logged-out visitors can read nothing.
create policy flats_select_admin_or_current_member
  on public.flats
  for select
  to authenticated
  using (
    public.is_admin()
    or (
      public.is_active_user()
      and exists (
        select 1
        from public.flat_residents fr
        where fr.flat_id = flats.id
          and fr.profile_id = auth.uid()
          and fr.to_date is null
      )
    )
  );

create policy flats_insert_admin
  on public.flats
  for insert
  to authenticated
  with check (public.is_admin());

create policy flats_update_admin
  on public.flats
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- flat_residents:
-- - Active admins can read, insert, and update residency records.
-- - Active members can read only their own residency records.
-- - Inactive users and logged-out visitors can read nothing.
create policy flat_residents_select_admin_or_self
  on public.flat_residents
  for select
  to authenticated
  using (
    public.is_admin()
    or (public.is_active_user() and profile_id = auth.uid())
  );

create policy flat_residents_insert_admin
  on public.flat_residents
  for insert
  to authenticated
  with check (public.is_admin());

create policy flat_residents_update_admin
  on public.flat_residents
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- audit_log:
-- - Only active admins can read.
-- - Nobody can insert, update, or delete from the app (filled only by triggers).
create policy audit_log_select_admin
  on public.audit_log
  for select
  to authenticated
  using (public.is_admin());
