-- Phase 7 real Postgres tests: month closing locks, immutable snapshots, linked reversals, and reports.
-- Runs inside a transaction and always ends with ROLLBACK.

begin;

do $$
declare
  v_admin_id constant uuid := '77777777-7777-4777-8777-777777777701';
  v_member_id constant uuid := '77777777-7777-4777-8777-777777777702';
  v_flat_id uuid;
  v_cat_id uuid;
  v_exp_id uuid;
  v_jan_before jsonb;
  v_jan_after jsonb;
  v_feb_after jsonb;
  v_report_jan jsonb;
  v_member_report jsonb;
  v_blocked boolean;
  v_count integer;
  v_passes integer := 0;
  v_failures integer := 0;
begin
  -- Clean existing rows ONLY inside this rolled-back transaction so closing starts at 2026-01.
  alter table public.month_closings disable trigger month_closings_no_delete;
  alter table public.payment_allocations disable trigger payment_allocations_prevent_hard_delete;
  alter table public.payments disable trigger payments_prevent_hard_delete;
  alter table public.maintenance_charges disable trigger maintenance_charges_prevent_hard_delete;
  alter table public.expenses disable trigger expenses_prevent_hard_delete;
  alter table public.other_income disable trigger other_income_prevent_hard_delete;
  alter table public.account_transfers disable trigger account_transfers_prevent_hard_delete;
  alter table public.expense_categories disable trigger expense_categories_prevent_hard_delete;
  alter table public.flats disable trigger flats_prevent_hard_delete;

  delete from public.month_closings;
  delete from public.payment_allocations;
  delete from public.payments;
  delete from public.maintenance_charges;
  delete from public.expenses;
  delete from public.other_income;
  delete from public.account_transfers;
  delete from public.expense_categories;
  delete from public.flat_residents;
  delete from public.flats;

  alter table public.month_closings enable trigger month_closings_no_delete;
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
    (v_admin_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p7-admin@test.local', 'hash', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
    (v_member_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p7-member@test.local', 'hash', now(), '{}'::jsonb, '{}'::jsonb, now(), now());

  insert into public.society_settings (
    id, name, due_day, opening_cash, opening_bank, opening_date
  ) values (
    1, 'P7 Test Society', 5, 1000.00, 4000.00, date '2026-01-01'
  )
  on conflict (id) do update
    set name = 'P7 Test Society',
        due_day = 5,
        opening_cash = 1000.00,
        opening_bank = 4000.00,
        opening_date = date '2026-01-01';

  insert into public.profiles (id, full_name, role, is_active) values
    (v_admin_id, 'P7 Admin', 'admin', true),
    (v_member_id, 'P7 Member', 'member', true);

  insert into public.flats (flat_number, monthly_amount, is_active)
  values ('P7-101', 1500.00, true) returning id into v_flat_id;

  insert into public.flat_residents (flat_id, profile_id, relation, from_date, to_date)
  values (v_flat_id, v_member_id, 'owner', date '2026-01-01', null);

  perform set_config('request.jwt.claim.sub', v_admin_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  set local role authenticated;

  insert into public.expense_categories (name) values ('P7 Water') returning id into v_cat_id;

  perform public.generate_monthly_charges(date '2026-01-01');
  perform public.record_payment(v_flat_id, 2500.00, date '2026-01-05', 'cash', null, gen_random_uuid());

  insert into public.expenses (title, category_id, amount, expense_date, method, status, created_by)
  values ('Water Tanker', v_cat_id, 600.00, date '2026-01-12', 'cash', 'active', v_admin_id)
  returning id into v_exp_id;

  -- Snapshot Jan before closing
  v_jan_before := public.get_society_month_totals(date '2026-01-01');

  -- 1. Out-of-order close (Feb before Jan) rejected
  v_blocked := false;
  begin
    perform public.close_month(date '2026-02-01');
  exception when invalid_parameter_value then
    v_blocked := true;
  end;
  if v_blocked then
    v_passes := v_passes + 1;
    raise notice 'PASS: out-of-order month close blocked';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: out-of-order month close was allowed';
  end if;

  -- 2. Close Jan 2026
  perform public.close_month(date '2026-01-01');
  v_passes := v_passes + 1;
  raise notice 'PASS: Jan 2026 closed cleanly';

  -- 3. Closed month rejects new expense dated in Jan 2026
  v_blocked := false;
  begin
    insert into public.expenses (title, category_id, amount, expense_date, method, status, created_by)
    values ('Late Jan Expense', v_cat_id, 200.00, date '2026-01-20', 'cash', 'active', v_admin_id);
  exception when invalid_parameter_value then
    v_blocked := true;
  end;
  if v_blocked then
    v_passes := v_passes + 1;
    raise notice 'PASS: new expense in closed month blocked';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: new expense in closed month was allowed';
  end if;

  -- 4. Closed month rejects voiding/editing Jan expense
  v_blocked := false;
  begin
    update public.expenses set status = 'void', void_reason = 'Edit closed' where id = v_exp_id;
  exception when invalid_parameter_value then
    v_blocked := true;
  end;
  if v_blocked then
    v_passes := v_passes + 1;
    raise notice 'PASS: voiding expense in closed month blocked';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: voiding expense in closed month was allowed';
  end if;

  -- 5. Closed month rejects new payment dated in Jan 2026
  v_blocked := false;
  begin
    perform public.record_payment(v_flat_id, 100.00, date '2026-01-25', 'upi', null, gen_random_uuid());
  exception when invalid_parameter_value then
    v_blocked := true;
  end;
  if v_blocked then
    v_passes := v_passes + 1;
    raise notice 'PASS: new payment in closed month blocked';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: new payment in closed month was allowed';
  end if;

  -- 6. Generate Feb charge (uses Jan's 1000.00 advance!) and record linked reversal in Feb
  perform public.generate_monthly_charges(date '2026-02-01');
  perform public.reverse_closed_entry('expenses', v_exp_id, date '2026-02-10', 'Vendor refunded water tanker');

  v_jan_after := public.get_society_month_totals(date '2026-01-01');
  v_report_jan := public.get_report_data('month', '2026-01');
  v_feb_after := public.get_society_month_totals(date '2026-02-01');

  -- Closed Jan totals & report must remain IDENTICAL (6900.00 closing, 600.00 expenses)
  if (v_jan_after->>'closing_balance')::numeric = (v_jan_before->>'closing_balance')::numeric
     and (v_report_jan->'summary'->>'closing_balance')::numeric = (v_jan_before->>'closing_balance')::numeric
     and (v_report_jan->'summary'->>'expenses')::numeric = 600.00
     and (v_feb_after->>'expenses')::numeric = -600.00
     and (v_feb_after->>'closing_balance')::numeric = 7500.00 then
    v_passes := v_passes + 1;
    raise notice 'PASS: closed Jan stayed frozen (6900) and Feb reversal added back 600 (7500)';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: jan_before=%, jan_after=%, feb_after=%', v_jan_before, v_jan_after, v_feb_after;
  end if;

  reset role;

  -- 7. Member cannot read month_closings or call get_report_data, can call get_member_report_data
  perform set_config('request.jwt.claim.sub', v_member_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_member_id::text, 'role', 'authenticated')::text, true);
  set local role authenticated;

  select count(*) into v_count from public.month_closings;
  if v_count = 0 then
    v_passes := v_passes + 1;
    raise notice 'PASS: member cannot read month_closings';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: member read % month_closings rows', v_count;
  end if;

  v_blocked := false;
  begin
    perform public.get_report_data('month', '2026-01');
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if v_blocked then
    v_passes := v_passes + 1;
    raise notice 'PASS: member blocked from calling get_report_data';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: member called get_report_data';
  end if;

  v_member_report := public.get_member_report_data('month', '2026-01');
  if (v_member_report->'summary'->>'closing_balance')::numeric = 6900.00
     and not (v_member_report ? 'collections')
     and not (v_member_report ? 'pending_dues') then
    v_passes := v_passes + 1;
    raise notice 'PASS: member report returns frozen summary & categories only';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: member report mismatch: %', v_member_report;
  end if;

  reset role;

  raise notice 'SUMMARY: % passed, % failed', v_passes, v_failures;
  if v_failures > 0 then
    raise exception 'Phase 7 SQL tests failed with % failure(s)', v_failures;
  end if;
end;
$$;

rollback;
