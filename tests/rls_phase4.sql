-- Phase 4 real Postgres RLS & billing function tests.
-- Runs inside a transaction and always ends with ROLLBACK.

begin;

do $$
declare
  v_admin_id constant uuid := '33333333-3333-4333-8333-333333333301';
  v_member_a_id constant uuid := '33333333-3333-4333-8333-333333333302';
  v_member_b_id constant uuid := '33333333-3333-4333-8333-333333333303';
  v_flat_a uuid;
  v_flat_b uuid;
  v_pay1 jsonb;
  v_pay2 jsonb;
  v_pay_dup jsonb;
  v_gen1 jsonb;
  v_gen2 jsonb;
  v_pending numeric(12,2);
  v_count integer;
  v_blocked boolean;
  v_passes integer := 0;
  v_failures integer := 0;
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values
    (v_admin_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p4-admin@test.local', 'hash', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
    (v_member_a_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p4-a@test.local', 'hash', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
    (v_member_b_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p4-b@test.local', 'hash', now(), '{}'::jsonb, '{}'::jsonb, now(), now());

  insert into public.society_settings (
    id, name, due_day, opening_cash, opening_bank, opening_date
  ) values (
    1, 'P4 Test Society', 6, 0.00, 0.00, date '2026-01-01'
  )
  on conflict (id) do update
    set due_day = 6;

  insert into public.profiles (id, full_name, role, is_active) values
    (v_admin_id, 'P4 Admin', 'admin', true),
    (v_member_a_id, 'P4 Member A', 'member', true),
    (v_member_b_id, 'P4 Member B', 'member', true);

  insert into public.flats (flat_number, monthly_amount, is_active)
  values ('P4-A1', 1400.00, true) returning id into v_flat_a;

  insert into public.flats (flat_number, monthly_amount, is_active)
  values ('P4-B1', 2150.50, true) returning id into v_flat_b;

  -- Member A moved in Feb 2026 (must NOT see Jan 2026 or 2025 arrears).
  insert into public.flat_residents (flat_id, profile_id, relation, from_date, to_date) values
    (v_flat_a, v_member_a_id, 'owner', date '2026-02-01', null),
    (v_flat_b, v_member_b_id, 'owner', date '2026-01-01', null);

  -- Switch to admin
  perform set_config('request.jwt.claim.sub', v_admin_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- 1. Generate monthly charges twice -> no duplicates
  v_gen1 := public.generate_monthly_charges(date '2026-01-01');
  v_gen2 := public.generate_monthly_charges(date '2026-01-01');
  if (v_gen1->>'created_count')::int >= 2 and (v_gen2->>'created_count')::int = 0 then
    v_passes := v_passes + 1;
    raise notice 'PASS: generate_monthly_charges is idempotent';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: generate_monthly_charges idempotency failed';
  end if;

  -- 2. Add arrears (Dec 2025) and generate Feb 2026
  perform public.add_arrears(v_flat_a, 800.00, date '2025-12-15');
  perform public.generate_monthly_charges(date '2026-02-01');

  -- 3. Record payment covering arrears (800) + Jan (1400) + partial Feb (300) = 2500
  v_pay1 := public.record_payment(
    v_flat_a, 2500.00, date '2026-02-05', 'upi', 'UTR-1', '44444444-4444-4444-8444-444444444401'
  );
  -- Double submit with same request_id
  v_pay_dup := public.record_payment(
    v_flat_a, 2500.00, date '2026-02-05', 'upi', 'UTR-1', '44444444-4444-4444-8444-444444444401'
  );
  if (v_pay1->>'payment_id') = (v_pay_dup->>'payment_id') and (v_pay_dup->>'duplicate')::boolean then
    v_passes := v_passes + 1;
    raise notice 'PASS: double submit returned existing payment (%)', v_pay1->>'receipt_no';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: double submit created duplicate payment';
  end if;

  -- 4. Second payment on flat A leaves advance (pay 2000 -> clears remaining 1100 Feb + 900 advance)
  v_pay2 := public.record_payment(
    v_flat_a, 2000.00, date '2026-02-10', 'cash', null, '44444444-4444-4444-8444-444444444402'
  );
  if (v_pay2->>'advance_remaining')::numeric = 900.00 then
    v_passes := v_passes + 1;
    raise notice 'PASS: advance calculated accurately (900.00)';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: expected advance 900.00, got %', v_pay2->>'advance_remaining';
  end if;

  -- 5. Void payment 1 -> replay payment 2 (2000) settles arrears (800) + Jan (1200) -> Feb 1400 pending!
  perform public.void_payment((v_pay1->>'payment_id')::uuid, 'Wrong flat entered');
  select count(*) into v_count
  from public.payment_allocations
  where payment_id = (v_pay1->>'payment_id')::uuid and is_reversed = true;
  if v_count > 0 then
    v_passes := v_passes + 1;
    raise notice 'PASS: void_payment reversed allocations and kept history';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: void_payment did not reverse allocations';
  end if;

  reset role;

  -- 6. Member A checks: sees only own flat from Feb 2026 onward, cannot see flat B
  perform set_config('request.jwt.claim.sub', v_member_a_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_member_a_id::text, 'role', 'authenticated')::text, true);
  set local role authenticated;

  select count(*) into v_count from public.maintenance_charges;
  if v_count = 1 then
    v_passes := v_passes + 1;
    raise notice 'PASS: member A reads only own flat charge from move-in month';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: member A expected 1 charge, saw %', v_count;
  end if;

  v_pending := public.get_my_flat_pending();
  if v_pending = 1400.00 then
    v_passes := v_passes + 1;
    raise notice 'PASS: member A get_my_flat_pending returned 1400.00';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: member A expected pending 1400.00, got %', v_pending;
  end if;

  -- 7. Member A blocked from direct insert and calling admin functions
  v_blocked := false;
  begin
    insert into public.payments (flat_id, amount, paid_on, method, receipt_no, request_id)
    values (v_flat_a, 10.00, date '2026-02-15', 'cash', 'RCP-HACK', gen_random_uuid());
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if v_blocked then
    v_passes := v_passes + 1;
    raise notice 'PASS: member blocked from direct write to payments';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: member wrote directly to payments';
  end if;

  v_blocked := false;
  begin
    perform public.record_payment(v_flat_b, 100.00, date '2026-02-15', 'cash', null, gen_random_uuid());
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if v_blocked then
    v_passes := v_passes + 1;
    raise notice 'PASS: member blocked from calling record_payment';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: member called record_payment';
  end if;

  reset role;

  raise notice 'SUMMARY: % passed, % failed', v_passes, v_failures;
  if v_failures > 0 then
    raise exception 'Phase 4 SQL tests failed with % failure(s)', v_failures;
  end if;
end;
$$;

rollback;
