-- Phase 5: Expenses, categories, other income, and private bill storage bucket
-- No preset categories. No hard deletes for anyone.

-- 1. expense_categories (none preset)
create table public.expense_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (btrim(name) <> ''),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index expense_categories_name_normalized_idx
  on public.expense_categories (lower(btrim(name)));

-- 2. expenses
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  title text not null check (btrim(title) <> ''),
  category_id uuid not null references public.expense_categories(id) on delete restrict,
  amount numeric(12,2) not null check (amount > 0),
  expense_date date not null,
  method text not null check (method in ('cash', 'upi', 'bank_transfer', 'cheque')),
  description text,
  receipt_path text,
  status text not null default 'active' check (status in ('active', 'void')),
  void_reason text,
  voided_at timestamptz,
  voided_by uuid,
  last_edit_reason text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'void' or btrim(coalesce(void_reason, '')) <> '')
);

create index expenses_date_idx on public.expenses (expense_date desc);
create index expenses_category_idx on public.expenses (category_id);
create index expenses_status_idx on public.expenses (status);

-- 3. other_income
create table public.other_income (
  id uuid primary key default gen_random_uuid(),
  title text not null check (btrim(title) <> ''),
  amount numeric(12,2) not null check (amount > 0),
  received_on date not null,
  method text not null check (method in ('cash', 'upi', 'bank_transfer', 'cheque')),
  reference_no text,
  status text not null default 'active' check (status in ('active', 'void')),
  void_reason text,
  voided_at timestamptz,
  voided_by uuid,
  last_edit_reason text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'void' or btrim(coalesce(void_reason, '')) <> '')
);

create index other_income_received_on_idx on public.other_income (received_on desc);
create index other_income_status_idx on public.other_income (status);

-- Triggers: updated_at, no hard deletes, and audit_log
create trigger expense_categories_set_updated_at
  before update on public.expense_categories
  for each row execute function public.set_updated_at();

create trigger expenses_set_updated_at
  before update on public.expenses
  for each row execute function public.set_updated_at();

create trigger other_income_set_updated_at
  before update on public.other_income
  for each row execute function public.set_updated_at();

create trigger expense_categories_prevent_hard_delete
  before delete on public.expense_categories
  for each row execute function public.prevent_hard_delete();

create trigger expenses_prevent_hard_delete
  before delete on public.expenses
  for each row execute function public.prevent_hard_delete();

create trigger other_income_prevent_hard_delete
  before delete on public.other_income
  for each row execute function public.prevent_hard_delete();

create trigger expense_categories_audit
  after insert or update or delete on public.expense_categories
  for each row execute function public.write_audit_log();

create trigger expenses_audit
  after insert or update or delete on public.expenses
  for each row execute function public.write_audit_log();

create trigger other_income_audit
  after insert or update or delete on public.other_income
  for each row execute function public.write_audit_log();

-- Privileges: no DELETE for anyone; anon gets nothing.
revoke all on public.expense_categories from public, anon, authenticated;
revoke all on public.expenses from public, anon, authenticated;
revoke all on public.other_income from public, anon, authenticated;

grant select, insert, update on public.expense_categories to authenticated;
grant select, insert, update on public.expenses to authenticated;
grant select, insert, update on public.other_income to authenticated;

-- Enable Row Level Security on every table.
alter table public.expense_categories enable row level security;
alter table public.expenses enable row level security;
alter table public.other_income enable row level security;

-- expense_categories policies:
-- Admin can read, insert, update. Active members can read category names.
create policy expense_categories_select_admin_or_member
  on public.expense_categories
  for select
  to authenticated
  using (public.is_admin() or public.is_active_user());

create policy expense_categories_insert_admin
  on public.expense_categories
  for insert
  to authenticated
  with check (public.is_admin());

create policy expense_categories_update_admin
  on public.expense_categories
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- expenses policies:
-- Admin can read (active + void), insert, update.
-- Active members can read ONLY active expenses (voided entries are hidden).
create policy expenses_select_admin_or_active_member
  on public.expenses
  for select
  to authenticated
  using (
    public.is_admin()
    or (public.is_active_user() and status = 'active')
  );

create policy expenses_insert_admin
  on public.expenses
  for insert
  to authenticated
  with check (public.is_admin());

create policy expenses_update_admin
  on public.expenses
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- other_income policies: admin only.
create policy other_income_select_admin
  on public.other_income
  for select
  to authenticated
  using (public.is_admin());

create policy other_income_insert_admin
  on public.other_income
  for insert
  to authenticated
  with check (public.is_admin());

create policy other_income_update_admin
  on public.other_income
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 4. Private Supabase Storage bucket for expense bills (JPG, PNG, PDF, max 5 MB).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'expense-bills',
  'expense-bills',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'application/pdf']
)
on conflict (id) do update
  set public = false,
      file_size_limit = 5242880,
      allowed_mime_types = array['image/jpeg', 'image/png', 'application/pdf'];

-- Storage policies:
-- - Only active admin can upload and read directly.
-- - NO UPDATE or DELETE policy so replaced bills are kept forever for history.
-- - Active members view bills ONLY via short-lived signed URLs issued by the server.
create policy expense_bills_admin_insert
  on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'expense-bills' and public.is_admin());

create policy expense_bills_admin_select
  on storage.objects
  for select
  to authenticated
  using (bucket_id = 'expense-bills' and public.is_admin());
