-- Phase 2: Forced password change flag and server-side login rate limiting

-- 1. Add must_change_password to profiles.
alter table public.profiles
  add column must_change_password boolean not null default false;

-- 2. Extend profile field protection so non-admin app users cannot change
--    id, role, is_active, or must_change_password directly from the browser.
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
      or new.must_change_password is distinct from old.must_change_password
    then
      raise exception 'Only an active admin or server action can change protected profile fields.';
    end if;
  end if;

  return new;
end;
$$;

-- 3. Server-only login attempt tracking for brute-force protection.
--    Stores only SHA-256 hashes (never raw emails, flat numbers, IPs, or passwords).
create table public.login_attempts (
  key text primary key,
  failed_count integer not null default 0 check (failed_count >= 0),
  window_started_at timestamptz not null default now(),
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index login_attempts_locked_until_idx
  on public.login_attempts (locked_until)
  where locked_until is not null;

create trigger login_attempts_set_updated_at
  before update on public.login_attempts
  for each row execute function public.set_updated_at();

-- Enable RLS with no policies and revoke all privileges from browser/app roles.
-- Only server code using SUPABASE_SECRET_KEY can read or update this table.
alter table public.login_attempts enable row level security;
revoke all on public.login_attempts from public, anon, authenticated;
