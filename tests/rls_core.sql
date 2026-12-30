-- Core RLS & constraints test script.
-- Creates temporary users, flats, residents, and settings inside a transaction,
-- prints PASS / FAIL for each check, and always ends with ROLLBACK.

begin;

do $$
declare
  v_admin_id constant uuid := '11111111-1111-4111-8111-111111111101';
  v_member_a_id constant uuid := '11111111-1111-4111-8111-111111111102';
  v_member_b_id constant uuid := '11111111-1111-4111-8111-111111111103';
  v_inactive_member_id constant uuid := '11111111-1111-4111-8111-111111111104';
  v_inactive_admin_id constant uuid := '11111111-1111-4111-8111-111111111105';

  v_flat_a_id uuid;
  v_flat_b_id uuid;
  v_flat_old_id uuid;

  v_count integer;
  v_updated integer;
  v_blocked boolean;
  v_failures integer := 0;
  v_passes integer := 0;
begin
  -- Helper: record pass/fail without aborting remaining checks.
  -- 1. Seed temporary auth users and core rows as database owner.
  insert into auth.users (
    id,
    instance_id,
    aud,
    role,
    email,
    encrypted_password,
    email_confirmed_at,
    raw_app_meta_data,
    raw_user_meta_data,
    created_at,
    updated_at
  ) values
    (v_admin_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rls-admin@test.local', 'not-a-real-hash', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
    (v_member_a_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rls-a@test.local', 'not-a-real-hash', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
    (v_member_b_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rls-b@test.local', 'not-a-real-hash', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
    (v_inactive_member_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rls-inactive-m@test.local', 'not-a-real-hash', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
    (v_inactive_admin_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rls-inactive-a@test.local', 'not-a-real-hash', now(), '{}'::jsonb, '{}'::jsonb, now(), now());

  insert into public.society_settings (
    id, name, due_day, opening_cash, opening_bank, opening_date
  ) values (
    1, 'Test Society', 5, 1000.00, 5000.00, date '2026-01-01'
  )
  on conflict (id) do update
    set name = excluded.name;

  insert into public.profiles (id, full_name, email, role, is_active) values
    (v_admin_id, 'Test Admin', 'rls-admin@test.local', 'admin', true),
    (v_member_a_id, 'Member A', 'rls-a@test.local', 'member', true),
    (v_member_b_id, 'Member B', 'rls-b@test.local', 'member', true),
    (v_inactive_member_id, 'Inactive Member', 'rls-inactive-m@test.local', 'member', false),
    (v_inactive_admin_id, 'Inactive Admin', 'rls-inactive-a@test.local', 'admin', false);

  insert into public.flats (flat_number, monthly_amount, is_active)
  values ('TEST-A1', 1500.00, true)
  returning id into v_flat_a_id;

  insert into public.flats (flat_number, monthly_amount, is_active)
  values ('TEST-B1', 2000.00, true)
  returning id into v_flat_b_id;

  insert into public.flats (flat_number, monthly_amount, is_active)
  values ('TEST-OLD1', 1200.00, true)
  returning id into v_flat_old_id;

  -- Member A currently lives in TEST-A1 and previously lived in TEST-OLD1.
  insert into public.flat_residents (flat_id, profile_id, relation, from_date, to_date) values
    (v_flat_old_id, v_member_a_id, 'tenant', date '2024-01-01', date '2025-12-31'),
    (v_flat_a_id, v_member_a_id, 'owner', date '2026-01-01', null),
    (v_flat_b_id, v_member_b_id, 'owner', date '2026-01-01', null);

  -- 2. Verify audit_log captured trigger inserts.
  select count(*) into v_count
  from public.audit_log
  where table_name in ('society_settings', 'profiles', 'flats', 'flat_residents');

  if v_count >= 12 then
    v_passes := v_passes + 1;
    raise notice 'PASS: audit_log recorded trigger entries (% rows)', v_count;
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: audit_log expected >= 12 rows, got %', v_count;
  end if;

  -- 3. Constraint checks (as database owner).
  v_blocked := false;
  begin
    insert into public.flat_residents (flat_id, profile_id, relation, from_date, to_date)
    values (v_flat_a_id, v_inactive_member_id, 'tenant', date '2026-02-01', null);
  exception when unique_violation then
    v_blocked := true;
  end;
  if v_blocked then
    v_passes := v_passes + 1;
    raise notice 'PASS: second current resident on same flat blocked';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: second current resident on same flat was allowed';
  end if;

  v_blocked := false;
  begin
    insert into public.society_settings (id, name, due_day, opening_cash, opening_bank, opening_date)
    values (2, 'Second Society', 10, 0.00, 0.00, date '2026-01-01');
  exception when check_violation then
    v_blocked := true;
  end;
  if v_blocked then
    v_passes := v_passes + 1;
    raise notice 'PASS: second society_settings row blocked';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: second society_settings row was allowed';
  end if;

  v_blocked := false;
  begin
    insert into public.flats (flat_number, monthly_amount, is_active)
    values ('TEST-ZERO', 0.00, true);
  exception when check_violation then
    v_blocked := true;
  end;
  if v_blocked then
    v_passes := v_passes + 1;
    raise notice 'PASS: flat monthly_amount <= 0 blocked';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: flat monthly_amount <= 0 was allowed';
  end if;

  v_blocked := false;
  begin
    delete from public.flats where id = v_flat_old_id;
  exception when raise_exception then
    v_blocked := true;
  end;
  if v_blocked then
    v_passes := v_passes + 1;
    raise notice 'PASS: hard delete on flats blocked by trigger';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: hard delete on flats was allowed';
  end if;

  v_blocked := false;
  begin
    delete from public.profiles where id = v_inactive_member_id;
  exception when raise_exception then
    v_blocked := true;
  end;
  if v_blocked then
    v_passes := v_passes + 1;
    raise notice 'PASS: hard delete on profiles blocked by trigger';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: hard delete on profiles was allowed';
  end if;

  -- 4. Logged-out visitor (anon) cannot read any table.
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '{}', true);
  set local role anon;

  v_blocked := false;
  begin
    select count(*) into v_count from public.flats;
    v_blocked := (v_count = 0);
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  reset role;
  if v_blocked then
    v_passes := v_passes + 1;
    raise notice 'PASS: anon cannot read flats';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: anon could read flats';
  end if;

  set local role anon;
  v_blocked := false;
  begin
    select count(*) into v_count from public.profiles;
    v_blocked := (v_count = 0);
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  reset role;
  if v_blocked then
    v_passes := v_passes + 1;
    raise notice 'PASS: anon cannot read profiles';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: anon could read profiles';
  end if;

  set local role anon;
  v_blocked := false;
  begin
    select count(*) into v_count from public.audit_log;
    v_blocked := (v_count = 0);
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  reset role;
  if v_blocked then
    v_passes := v_passes + 1;
    raise notice 'PASS: anon cannot read audit_log';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: anon could read audit_log';
  end if;

  -- 5. Inactive member can read nothing.
  perform set_config('request.jwt.claim.sub', v_inactive_member_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_inactive_member_id::text, 'role', 'authenticated')::text, true);
  set local role authenticated;

  select
    (select count(*) from public.society_settings)
    + (select count(*) from public.profiles)
    + (select count(*) from public.flats)
    + (select count(*) from public.flat_residents)
    + (select count(*) from public.audit_log)
  into v_count;
  reset role;
  if v_count = 0 then
    v_passes := v_passes + 1;
    raise notice 'PASS: inactive member reads 0 rows across all tables';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: inactive member read % rows across tables', v_count;
  end if;

  -- 6. Inactive admin can read nothing.
  perform set_config('request.jwt.claim.sub', v_inactive_admin_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_inactive_admin_id::text, 'role', 'authenticated')::text, true);
  set local role authenticated;

  select
    (select count(*) from public.society_settings)
    + (select count(*) from public.profiles)
    + (select count(*) from public.flats)
    + (select count(*) from public.flat_residents)
    + (select count(*) from public.audit_log)
  into v_count;
  reset role;
  if v_count = 0 then
    v_passes := v_passes + 1;
    raise notice 'PASS: inactive admin reads 0 rows across all tables';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: inactive admin read % rows across tables', v_count;
  end if;

  -- 7. Active Member A permissions.
  perform set_config('request.jwt.claim.sub', v_member_a_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_member_a_id::text, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- Own profile only
  select count(*) into v_count from public.profiles;
  if v_count = 1 then
    select count(*) into v_count from public.profiles where id = v_member_a_id;
  else
    v_count := 0;
  end if;
  reset role;
  if v_count = 1 then
    v_passes := v_passes + 1;
    raise notice 'PASS: member A reads only their own profile';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: member A profile visibility check failed';
  end if;

  -- Own current flat only (TEST-A1; not TEST-B1 and not past TEST-OLD1)
  set local role authenticated;
  select count(*) into v_count from public.flats;
  if v_count = 1 then
    select count(*) into v_count from public.flats where id = v_flat_a_id;
  else
    v_count := 0;
  end if;
  reset role;
  if v_count = 1 then
    v_passes := v_passes + 1;
    raise notice 'PASS: member A reads only their current flat';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: member A flat visibility check failed';
  end if;

  -- Own residency records only (TEST-A1 and TEST-OLD1, not TEST-B1)
  set local role authenticated;
  select count(*) into v_count from public.flat_residents;
  if v_count = 2 then
    select count(*) into v_count from public.flat_residents where profile_id = v_member_a_id;
  else
    v_count := 0;
  end if;
  reset role;
  if v_count = 2 then
    v_passes := v_passes + 1;
    raise notice 'PASS: member A reads only their own residency records';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: member A residency visibility check failed';
  end if;

  -- Cannot read society_settings or audit_log
  set local role authenticated;
  select (select count(*) from public.society_settings) + (select count(*) from public.audit_log)
  into v_count;
  reset role;
  if v_count = 0 then
    v_passes := v_passes + 1;
    raise notice 'PASS: member A cannot read society_settings or audit_log';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: member A read % restricted rows', v_count;
  end if;

  -- Cannot make themselves admin or deactivate themselves
  set local role authenticated;
  v_updated := 0;
  v_blocked := false;
  begin
    update public.profiles set role = 'admin' where id = v_member_a_id;
    get diagnostics v_updated = row_count;
    v_blocked := (v_updated = 0);
  exception when insufficient_privilege or raise_exception then
    v_blocked := true;
  end;
  reset role;
  if v_blocked then
    v_passes := v_passes + 1;
    raise notice 'PASS: member A cannot promote themselves to admin';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: member A changed their own role';
  end if;

  set local role authenticated;
  v_updated := 0;
  v_blocked := false;
  begin
    update public.profiles set is_active = false where id = v_member_a_id;
    get diagnostics v_updated = row_count;
    v_blocked := (v_updated = 0);
  exception when insufficient_privilege or raise_exception then
    v_blocked := true;
  end;
  reset role;
  if v_blocked then
    v_passes := v_passes + 1;
    raise notice 'PASS: member A cannot change their own active status';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: member A changed their own active status';
  end if;

  -- Cannot change another flat's data or insert a flat
  set local role authenticated;
  v_updated := 0;
  update public.flats set monthly_amount = 1.00 where id = v_flat_b_id;
  get diagnostics v_updated = row_count;
  reset role;
  if v_updated = 0 then
    v_passes := v_passes + 1;
    raise notice 'PASS: member A cannot modify another flat';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: member A modified another flat';
  end if;

  set local role authenticated;
  v_blocked := false;
  begin
    insert into public.flats (flat_number, monthly_amount, is_active)
    values ('TEST-HACK', 100.00, true);
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  reset role;
  if v_blocked then
    v_passes := v_passes + 1;
    raise notice 'PASS: member A cannot insert a flat';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: member A inserted a flat';
  end if;

  -- 8. Active Admin permissions.
  perform set_config('request.jwt.claim.sub', v_admin_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);

  set local role authenticated;
  select count(*) into v_count from public.flats;
  reset role;
  if v_count >= 3 then
    v_passes := v_passes + 1;
    raise notice 'PASS: admin can read all flats (% rows)', v_count;
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: admin read only % flats', v_count;
  end if;

  set local role authenticated;
  update public.flats set monthly_amount = 1600.00 where id = v_flat_a_id;
  get diagnostics v_updated = row_count;
  reset role;
  if v_updated = 1 then
    v_passes := v_passes + 1;
    raise notice 'PASS: admin can update flats';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: admin could not update flat';
  end if;

  set local role authenticated;
  select count(*) into v_count
  from public.audit_log
  where table_name = 'flats'
    and record_id = v_flat_a_id::text
    and action = 'UPDATE'
    and actor_id = v_admin_id;
  reset role;
  if v_count = 1 then
    v_passes := v_passes + 1;
    raise notice 'PASS: admin can read audit_log and actor_id is recorded';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: admin audit_log actor_id check expected 1 row, got %', v_count;
  end if;

  -- Admin cannot edit or delete audit_log
  set local role authenticated;
  v_blocked := false;
  begin
    update public.audit_log set action = 'DELETE';
    get diagnostics v_updated = row_count;
    v_blocked := (v_updated = 0);
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  reset role;
  if v_blocked then
    v_passes := v_passes + 1;
    raise notice 'PASS: admin cannot edit audit_log';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: admin edited audit_log';
  end if;

  set local role authenticated;
  v_blocked := false;
  begin
    delete from public.audit_log;
    get diagnostics v_updated = row_count;
    v_blocked := (v_updated = 0);
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  reset role;
  if v_blocked then
    v_passes := v_passes + 1;
    raise notice 'PASS: admin cannot delete audit_log';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: admin deleted audit_log';
  end if;

  -- Admin cannot hard-delete flats or profiles from the app
  set local role authenticated;
  v_blocked := false;
  begin
    delete from public.flats where id = v_flat_old_id;
  exception when insufficient_privilege or raise_exception then
    v_blocked := true;
  end;
  reset role;
  if v_blocked then
    v_passes := v_passes + 1;
    raise notice 'PASS: admin cannot hard-delete flats from the app';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: admin hard-deleted a flat';
  end if;

  raise notice 'SUMMARY: % passed, % failed', v_passes, v_failures;
  if v_failures > 0 then
    raise exception 'RLS test suite failed with % failure(s)', v_failures;
  end if;
end;
$$;

rollback;
