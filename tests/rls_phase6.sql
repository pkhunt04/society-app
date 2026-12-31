-- Phase 6 real Postgres dashboard, transfer, and RLS tests.
-- Uses a small made-up dataset covering arrears, advance, voids, pre-opening cutoff, and transfer.
-- Runs inside a transaction and always ends with ROLLBACK.

begin;

do $$
declare
  v_admin_id constant uuid := '66666666-6666-4666-8666-666666666601';
  v_member_a_id constant uuid := '66666666-6666-4666-8666-666666666602';
  v_member_b_id constant uuid := '66666666-6666-4666-8666-666666666603';
  v_flat_a uuid;
  v_flat_b uuid;
  v_cat_id uuid;
  v_pay_void jsonb;
  v_jan jsonb;
  v_feb jsonb;
  v_member_home jsonb;
  v_blocked boolean;
  v_count integer;
  v_passes integer := 0;
  v_failures integer := 0;
begin
  -- Clear existing rows ONLY inside this rolled-back transaction so totals match the exact dataset.
  alter table public.payment_allocations disable trigger payment_allocations_prevent_hard_delete;
  alter table public.payments disable trigger payments_prevent_hard_delete;
  alter table public.maintenance_charges disable trigger maintenance_charges_prevent_hard_delete;
  alter table public.expenses disable trigger expenses_prevent_hard_delete;
  alter table public.other_income disable trigger other_income_prevent_hard_delete;
  alter table public.account_transfers disable trigger account_transfers_prevent_hard_delete;
  alter table public.expense_categories disable trigger expense_categories_prevent_hard_delete;
  alter table public.flats disable trigger flats_prevent_hard_delete;

  delete from public.payment_allocations;
  delete from public.payments;
  delete from public.maintenance_charges;
  delete from public.expenses;
  delete from public.other_income;
  delete from public.account_transfers;
  delete from public.expense_categories;
  delete from public.flat_residents;
  delete from public.flats;

  alter table public.payment_allocations enable trigger payment_allocations_prevent_hard_delete;
  alter table public.payments enable trigger payments_prevent_hard_delete;
  alter table public.maintenance_charges enable trigger maintenance_charges_prevent_hard_delete;
  alter table public.expenses enable trigger expenses_prevent_hard_delete;
  alter table public.other_income enable trigger other_income_prevent_hard_delete;
  alter table public.account_transfers enable trigger account_transfers_prevent_hard_delete;
  alter table public.expense_categories enable trigger expense_categories_prevent_hard_delete;
  alter table public.flats enable trigger flats_prevent_hard_delete;

  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values
    (v_admin_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p6-admin@test.local', 'hash', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
    (v_member_a_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p6-a@test.local', 'hash', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
    (v_member_b_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p6-b@test.local', 'hash', now(), '{}'::jsonb, '{}'::jsonb, now(), now());

  insert into public.society_settings (
    id, name, due_day, opening_cash, opening_bank, opening_date
  ) values (
    1, 'P6 Test Society', 7, 1000.00, 5000.00, date '2026-01-01'
  )
  on conflict (id) do update
    set name = 'P6 Test Society',
        due_day = 7,
        opening_cash = 1000.00,
        opening_bank = 5000.00,
        opening_date = date '2026-01-01';

  insert into public.profiles (id, full_name, role, is_active) values
    (v_admin_id, 'P6 Admin', 'admin', true),
    (v_member_a_id, 'P6 Member A', 'member', true),
    (v_member_b_id, 'P6 Member B', 'member', true);

  insert into public.flats (flat_number, monthly_amount, is_active)
  values ('P6-A1', 1500.00, true) returning id into v_flat_a;

  insert into public.flats (flat_number, monthly_amount, is_active)
  values ('P6-B1', 2000.00, true) returning id into v_flat_b;

  insert into public.flat_residents (flat_id, profile_id, relation, from_date, to_date) values
    (v_flat_a, v_member_a_id, 'owner', date '2025-12-01', null),
    (v_flat_b, v_member_b_id, 'owner', date '2026-01-01', null);

  -- Switch to admin
  perform set_config('request.jwt.claim.sub', v_admin_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  set local role authenticated;

  insert into public.expense_categories (name) values ('P6 Repairs') returning id into v_cat_id;

  -- Arrears + monthly charges
  perform public.add_arrears(v_flat_a, 800.00, date '2025-12-15');
  perform public.generate_monthly_charges(date '2026-01-01');
  perform public.generate_monthly_charges(date '2026-02-01');

  -- Pre-opening-date payment & expense (must NOT count in cash/bank balances)
  perform public.record_payment(v_flat_a, 500.00, date '2025-12-30', 'cash', null, gen_random_uuid());
  insert into public.expenses (title, category_id, amount, expense_date, method, status, created_by)
  values ('Old Expense', v_cat_id, 200.00, date '2025-12-28', 'bank_transfer', 'active', v_admin_id);

  -- Active payments (Jan + Feb)
  perform public.record_payment(v_flat_a, 2500.00, date '2026-01-05', 'cash', null, gen_random_uuid());
  perform public.record_payment(v_flat_b, 1200.00, date '2026-01-10', 'upi', 'U1', gen_random_uuid());
  v_pay_void := public.record_payment(v_flat_b, 9999.00, date '2026-01-12', 'cash', null, gen_random_uuid());
  perform public.void_payment((v_pay_void->>'payment_id')::uuid, 'Mistake');
  perform public.record_payment(v_flat_a, 1300.00, date '2026-02-04', 'bank_transfer', 'B1', gen_random_uuid());

  -- Other income (active + void)
  insert into public.other_income (title, amount, received_on, method, status, created_by)
  values ('Hall', 700.00, date '2026-01-15', 'cheque', 'active', v_admin_id);
  insert into public.other_income (title, amount, received_on, method, status, void_reason, created_by)
  values ('Void Inc', 400.00, date '2026-01-16', 'cash', 'void', 'Duplicate', v_admin_id);

  -- Expenses (active + void)
  insert into public.expenses (title, category_id, amount, expense_date, method, status, created_by)
  values ('Cleaning', v_cat_id, 600.00, date '2026-01-20', 'cash', 'active', v_admin_id);
  insert into public.expenses (title, category_id, amount, expense_date, method, status, created_by)
  values ('Lift', v_cat_id, 1000.00, date '2026-01-22', 'upi', 'active', v_admin_id);
  insert into public.expenses (title, category_id, amount, expense_date, method, status, void_reason, created_by)
  values ('Void Exp', v_cat_id, 5000.00, date '2026-01-25', 'cash', 'void', 'Wrong', v_admin_id);

  -- Transfers (active cash_to_bank 1000 + void bank_to_cash 500)
  insert into public.account_transfers (transfer_date, amount, direction, note, status, created_by)
  values (date '2026-01-28', 1000.00, 'cash_to_bank', 'Deposit', 'active', v_admin_id);
  insert into public.account_transfers (transfer_date, amount, direction, note, status, void_reason, created_by)
  values (date '2026-01-29', 500.00, 'bank_to_cash', 'Mistake', 'void', 'Wrong', v_admin_id);

  v_jan := public.get_society_month_totals(date '2026-01-01');
  v_feb := public.get_society_month_totals(date '2026-02-01');

  -- 1. Expected excludes arrears (1500 + 2000 = 3500.00); pending_for_month = 800.00; total_pending = 2800.00
  if (v_jan->>'expected')::numeric = 3500.00
     and (v_jan->>'pending_for_month')::numeric = 800.00
     and (v_jan->>'total_pending')::numeric = 2800.00
     and (v_jan->>'opening_balance')::numeric = 6000.00
     and (v_jan->>'collected_cash')::numeric = 2500.00
     and (v_jan->>'collected_bank')::numeric = 1200.00
     and (v_jan->>'other_income')::numeric = 700.00
     and (v_jan->>'expenses')::numeric = 1600.00
     and (v_jan->>'closing_cash')::numeric = 1900.00
     and (v_jan->>'closing_bank')::numeric = 6900.00
     and (v_jan->>'closing_balance')::numeric = 8800.00 then
    v_passes := v_passes + 1;
    raise notice 'PASS: Jan 2026 totals match (opening 6000, closing cash 1900, bank 6900, total 8800)';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: Jan 2026 mismatch: %', v_jan;
  end if;

  -- 2. Feb opening matches Jan closing; available balance = 10100.00
  if (v_feb->>'opening_balance')::numeric = 8800.00
     and (v_feb->>'closing_balance')::numeric = 10100.00
     and (v_jan->>'available_balance')::numeric = 10100.00 then
    v_passes := v_passes + 1;
    raise notice 'PASS: Feb opening carries Jan closing and available balance is 10100.00';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: Feb reconciliation mismatch: %', v_feb;
  end if;

  reset role;

  -- 3. Switch to member A: cannot read account_transfers or call admin dashboard function
  perform set_config('request.jwt.claim.sub', v_member_a_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_member_a_id::text, 'role', 'authenticated')::text, true);
  set local role authenticated;

  select count(*) into v_count from public.account_transfers;
  if v_count = 0 then
    v_passes := v_passes + 1;
    raise notice 'PASS: member cannot read account_transfers';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: member read % account_transfers rows', v_count;
  end if;

  v_blocked := false;
  begin
    perform public.get_admin_dashboard_details(date '2026-01-01');
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if v_blocked then
    v_passes := v_passes + 1;
    raise notice 'PASS: member blocked from calling get_admin_dashboard_details';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: member called get_admin_dashboard_details';
  end if;

  -- 4. Member home summary shows same society balance, own flat only, and no other-flat lists
  v_member_home := public.get_member_home_summary(date '2026-01-01');
  if (v_member_home->'totals'->>'closing_balance')::numeric = 8800.00
     and (v_member_home->>'flat_number') = 'P6-A1'
     and not (v_member_home ? 'pending_flats')
     and not (v_member_home ? 'recent_payments') then
    v_passes := v_passes + 1;
    raise notice 'PASS: member home summary shows matching totals and own flat only';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: member home mismatch: %', v_member_home;
  end if;

  -- 5. Member cannot insert transfer
  v_blocked := false;
  begin
    insert into public.account_transfers (transfer_date, amount, direction)
    values (date '2026-01-30', 100.00, 'cash_to_bank');
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if v_blocked then
    v_passes := v_passes + 1;
    raise notice 'PASS: member cannot insert into account_transfers';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: member inserted into account_transfers';
  end if;

  reset role;

  raise notice 'SUMMARY: % passed, % failed', v_passes, v_failures;
  if v_failures > 0 then
    raise exception 'Phase 6 SQL tests failed with % failure(s)', v_failures;
  end if;
end;
$$;

rollback;
