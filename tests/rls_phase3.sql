-- Phase 3 database constraints, RPC, and audit_log tests.
-- Runs inside a transaction and always ends with ROLLBACK.

begin;

do $$
declare
  v_admin_id constant uuid := '22222222-2222-4222-8222-222222222201';
  v_member_1_id constant uuid := '22222222-2222-4222-8222-222222222202';
  v_member_2_id constant uuid := '22222222-2222-4222-8222-222222222203';
  v_flat_id uuid;
  v_blocked boolean;
  v_passes integer := 0;
  v_failures integer := 0;
  v_count integer;
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values
    (v_admin_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p3-admin@test.local', 'hash', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
    (v_member_1_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p3-m1@test.local', 'hash', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
    (v_member_2_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p3-m2@test.local', 'hash', now(), '{}'::jsonb, '{}'::jsonb, now(), now());

  insert into public.profiles (id, full_name, email, role, is_active)
  values (v_admin_id, 'P3 Admin', 'p3-admin@test.local', 'admin', true);

  insert into public.flats (flat_number, monthly_amount, is_active)
  values ('P3-101', 1500.00, true)
  returning id into v_flat_id;

  -- 1. Duplicate flat number (case/space insensitive) blocked.
  v_blocked := false;
  begin
    insert into public.flats (flat_number, monthly_amount, is_active)
    values ('  p3-101 ', 1800.00, true);
  exception when unique_violation then
    v_blocked := true;
  end;
  if v_blocked then
    v_passes := v_passes + 1;
    raise notice 'PASS: duplicate flat number blocked by unique index';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: duplicate flat number was allowed';
  end if;

  -- 2. Atomic assign_resident_records succeeds for first resident.
  perform public.assign_resident_records(
    v_member_1_id, v_flat_id, 'Member One', '9999999991', null, 'owner', date '2026-01-01'
  );
  v_passes := v_passes + 1;
  raise notice 'PASS: assign_resident_records created first resident';

  -- 3. Second current resident in the same flat blocked and rolled back cleanly.
  v_blocked := false;
  begin
    perform public.assign_resident_records(
      v_member_2_id, v_flat_id, 'Member Two', '9999999992', null, 'tenant', date '2026-02-01'
    );
  exception when unique_violation then
    v_blocked := true;
  end;

  select count(*) into v_count from public.profiles where id = v_member_2_id;
  if v_blocked and v_count = 0 then
    v_passes := v_passes + 1;
    raise notice 'PASS: second current resident blocked and profile rolled back';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: second current resident check failed (blocked=%, profile_count=%)', v_blocked, v_count;
  end if;

  -- 4. Authenticated member cannot execute assign_resident_records RPC.
  perform set_config('request.jwt.claim.sub', v_member_1_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_member_1_id::text, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_blocked := false;
  begin
    perform public.assign_resident_records(
      v_member_2_id, v_flat_id, 'Hack', '9999999999', null, 'tenant', date '2026-02-01'
    );
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  reset role;
  if v_blocked then
    v_passes := v_passes + 1;
    raise notice 'PASS: authenticated member cannot call assign_resident_records';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: authenticated member called assign_resident_records';
  end if;

  -- 5. PASSWORD_RESET action is accepted in audit_log.
  insert into public.audit_log (table_name, record_id, action, actor_id, new_data)
  values ('profiles', v_member_1_id::text, 'PASSWORD_RESET', v_admin_id, '{"event":"password_reset"}'::jsonb);
  v_passes := v_passes + 1;
  raise notice 'PASS: PASSWORD_RESET audit_log action accepted';

  raise notice 'SUMMARY: % passed, % failed', v_passes, v_failures;
  if v_failures > 0 then
    raise exception 'Phase 3 SQL tests failed with % failure(s)', v_failures;
  end if;
end;
$$;

rollback;
