-- Phase 5 RLS, no-hard-delete, audit_log, and storage bucket tests.
-- Runs inside a transaction and always ends with ROLLBACK.

begin;

do $$
declare
  v_admin_id constant uuid := '55555555-5555-4555-8555-555555555501';
  v_member_id constant uuid := '55555555-5555-4555-8555-555555555502';
  v_cat_id uuid;
  v_exp_active_id uuid;
  v_exp_void_id uuid;
  v_inc_id uuid;
  v_count integer;
  v_blocked boolean;
  v_passes integer := 0;
  v_failures integer := 0;
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values
    (v_admin_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p5-admin@test.local', 'hash', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
    (v_member_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p5-member@test.local', 'hash', now(), '{}'::jsonb, '{}'::jsonb, now(), now());

  insert into public.profiles (id, full_name, role, is_active) values
    (v_admin_id, 'P5 Admin', 'admin', true),
    (v_member_id, 'P5 Member', 'member', true);

  -- Admin creates category, active expense, voided expense, and other income
  perform set_config('request.jwt.claim.sub', v_admin_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  set local role authenticated;

  insert into public.expense_categories (name) values ('P5 Electricity') returning id into v_cat_id;

  insert into public.expenses (title, category_id, amount, expense_date, method, status, created_by)
  values ('Common Meter', v_cat_id, 1200.50, date '2026-01-10', 'upi', 'active', v_admin_id)
  returning id into v_exp_active_id;

  insert into public.expenses (title, category_id, amount, expense_date, method, status, void_reason, created_by)
  values ('Wrong Entry', v_cat_id, 5000.00, date '2026-01-11', 'cash', 'void', 'Duplicate', v_admin_id)
  returning id into v_exp_void_id;

  insert into public.other_income (title, amount, received_on, method, status, created_by)
  values ('Terrace Rental', 3000.00, date '2026-01-15', 'bank_transfer', 'active', v_admin_id)
  returning id into v_inc_id;

  update public.expenses
  set amount = 1350.00, last_edit_reason = 'Updated per bill'
  where id = v_exp_active_id;

  -- Check audit_log recorded old/new values and edit reason
  select count(*) into v_count
  from public.audit_log
  where table_name = 'expenses'
    and record_id = v_exp_active_id::text
    and action = 'UPDATE'
    and new_data->>'last_edit_reason' = 'Updated per bill';
  if v_count = 1 then
    v_passes := v_passes + 1;
    raise notice 'PASS: audit_log recorded expense edit with reason';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: audit_log missing expense edit reason';
  end if;

  -- Admin cannot hard-delete
  v_blocked := false;
  begin
    delete from public.expenses where id = v_exp_active_id;
  exception when insufficient_privilege or raise_exception then
    v_blocked := true;
  end;
  if v_blocked then
    v_passes := v_passes + 1;
    raise notice 'PASS: hard delete blocked on expenses';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: hard delete succeeded on expenses';
  end if;

  reset role;

  -- Switch to member
  perform set_config('request.jwt.claim.sub', v_member_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_member_id::text, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- Member sees active expense only (NOT voided)
  select count(*) into v_count from public.expenses where id in (v_exp_active_id, v_exp_void_id);
  if v_count = 1 then
    v_passes := v_passes + 1;
    raise notice 'PASS: member sees active expense only (voided hidden)';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: member expected 1 active expense, saw %', v_count;
  end if;

  -- Member cannot read other_income
  select count(*) into v_count from public.other_income;
  if v_count = 0 then
    v_passes := v_passes + 1;
    raise notice 'PASS: member cannot read other_income';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: member read % rows of other_income', v_count;
  end if;

  -- Member cannot insert expense
  v_blocked := false;
  begin
    insert into public.expenses (title, category_id, amount, expense_date, method, status)
    values ('Hack', v_cat_id, 100.00, date '2026-01-20', 'cash', 'active');
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if v_blocked then
    v_passes := v_passes + 1;
    raise notice 'PASS: member cannot insert expense';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: member inserted expense';
  end if;

  -- Member cannot update expense
  update public.expenses set amount = 1.00 where id = v_exp_active_id;
  get diagnostics v_count = row_count;
  if v_count = 0 then
    v_passes := v_passes + 1;
    raise notice 'PASS: member cannot update expense';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: member updated expense';
  end if;

  reset role;

  -- Storage bucket is private
  select count(*) into v_count
  from storage.buckets
  where id = 'expense-bills' and public = false and file_size_limit = 5242880;
  if v_count = 1 then
    v_passes := v_passes + 1;
    raise notice 'PASS: expense-bills bucket is private with 5 MB limit';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: expense-bills bucket misconfigured';
  end if;

  raise notice 'SUMMARY: % passed, % failed', v_passes, v_failures;
  if v_failures > 0 then
    raise exception 'Phase 5 SQL tests failed with % failure(s)', v_failures;
  end if;
end;
$$;

rollback;
