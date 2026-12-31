-- Phase 8 real Postgres tests: notifications recipients, settings switch, deduplication, and privacy.
-- Runs inside a transaction and always ends with ROLLBACK.

begin;

do $$
declare
  v_admin_id constant uuid := '88888888-8888-4888-8888-888888888801';
  v_member_a_id constant uuid := '88888888-8888-4888-8888-888888888802';
  v_member_b_id constant uuid := '88888888-8888-4888-8888-888888888803';
  v_inactive_id constant uuid := '88888888-8888-4888-8888-888888888804';
  v_flat_a uuid;
  v_flat_b uuid;
  v_cat_id uuid;
  v_exp_id uuid;
  v_pay_a jsonb;
  v_rem1 jsonb;
  v_rem2 jsonb;
  v_count integer;
  v_blocked boolean;
  v_passes integer := 0;
  v_failures integer := 0;
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values
    (v_admin_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p8-admin@test.local', 'hash', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
    (v_member_a_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p8-a@test.local', 'hash', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
    (v_member_b_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p8-b@test.local', 'hash', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
    (v_inactive_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p8-i@test.local', 'hash', now(), '{}'::jsonb, '{}'::jsonb, now(), now());

  -- Start with notifications_enabled = FALSE
  insert into public.society_settings (
    id, name, due_day, opening_cash, opening_bank, opening_date, notifications_enabled
  ) values (
    1, 'P8 Test Society', 5, 0.00, 0.00, date '2026-01-01', false
  )
  on conflict (id) do update
    set notifications_enabled = false, due_day = 5;

  insert into public.profiles (id, full_name, role, is_active) values
    (v_admin_id, 'P8 Admin', 'admin', true),
    (v_member_a_id, 'P8 Member A', 'member', true),
    (v_member_b_id, 'P8 Member B', 'member', true),
    (v_inactive_id, 'P8 Inactive', 'member', false);

  insert into public.flats (flat_number, monthly_amount, is_active)
  values ('P8-A1', 1500.00, true) returning id into v_flat_a;

  insert into public.flats (flat_number, monthly_amount, is_active)
  values ('P8-B1', 2000.00, true) returning id into v_flat_b;

  insert into public.flat_residents (flat_id, profile_id, relation, from_date, to_date) values
    (v_flat_a, v_member_a_id, 'owner', date '2026-01-01', null),
    (v_flat_b, v_member_b_id, 'owner', date '2026-01-01', null);

  insert into public.expense_categories (name) values ('P8 General') returning id into v_cat_id;

  -- 1. With switch OFF, inserting expense & payment sends ZERO notifications
  insert into public.expenses (title, category_id, amount, expense_date, method, status, created_by)
  values ('Old Register Expense', v_cat_id, 500.00, date '2026-01-05', 'cash', 'active', v_admin_id);

  select count(*) into v_count
  from public.notifications
  where user_id in (v_member_a_id, v_member_b_id, v_inactive_id);
  if v_count = 0 then
    v_passes := v_passes + 1;
    raise notice 'PASS: nothing sent when notifications_enabled is OFF';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: % notifications sent while switch was OFF', v_count;
  end if;

  -- 2. Turn switch ON -> skipped events must NOT appear retroactively
  update public.society_settings set notifications_enabled = true where id = 1;

  select count(*) into v_count
  from public.notifications
  where user_id in (v_member_a_id, v_member_b_id, v_inactive_id);
  if v_count = 0 then
    v_passes := v_passes + 1;
    raise notice 'PASS: skipped events are not sent when switch turns ON';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: skipped events sent retroactively (% rows)', v_count;
  end if;

  -- Switch to admin
  perform set_config('request.jwt.claim.sub', v_admin_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- 3. Generate monthly charges -> notifies each resident for their own flat
  perform public.generate_monthly_charges(date '2026-01-01');

  -- 4. Payment recorded for Flat A -> ONLY member A gets payment_recorded
  v_pay_a := public.record_payment(
    v_flat_a, 1500.00, date '2026-01-06', 'upi', 'U-P8', gen_random_uuid()
  );

  -- 5. Expense added & edited -> active members A and B get it (NOT inactive)
  insert into public.expenses (title, category_id, amount, expense_date, method, status, created_by)
  values ('P8 Pump Repair', v_cat_id, 900.00, date '2026-01-10', 'upi', 'active', v_admin_id)
  returning id into v_exp_id;

  update public.expenses
  set amount = 950.00, last_edit_reason = 'Updated bill'
  where id = v_exp_id;

  -- 6. Announcement published -> active members A and B get it (NOT inactive)
  insert into public.announcements (title, body, status, published_at, created_by)
  values ('P8 Meeting', 'Sunday at 10 AM', 'published', now(), v_admin_id);

  -- 7. Pending reminder -> Flat A is paid (0 pending), Flat B owes 2000 -> ONLY B notified, no duplicates
  v_rem1 := public.send_pending_reminders('test:p8:jan');
  v_rem2 := public.send_pending_reminders('test:p8:jan');

  reset role;

  -- Verify payment notification went ONLY to Member A
  select count(*) into v_count
  from public.notifications
  where type = 'payment_recorded'
    and user_id = v_member_a_id
    and event_key = 'payment:recorded:' || (v_pay_a->>'payment_id');
  if v_count = 1 and not exists (
    select 1 from public.notifications
    where type = 'payment_recorded'
      and user_id = v_member_b_id
      and event_key = 'payment:recorded:' || (v_pay_a->>'payment_id')
  ) then
    v_passes := v_passes + 1;
    raise notice 'PASS: payment_recorded notified only the flat resident';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: payment_recorded recipient mismatch';
  end if;

  -- Verify inactive user got ZERO notifications
  select count(*) into v_count from public.notifications where user_id = v_inactive_id;
  if v_count = 0 then
    v_passes := v_passes + 1;
    raise notice 'PASS: inactive user received 0 notifications';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: inactive user received % notifications', v_count;
  end if;

  -- Verify announcement notified active members A and B
  select count(*) into v_count
  from public.notifications
  where type = 'announcement_published' and user_id in (v_member_a_id, v_member_b_id);
  if v_count = 2 then
    v_passes := v_passes + 1;
    raise notice 'PASS: announcement notified both active members';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: announcement expected 2 rows, got %', v_count;
  end if;

  -- Verify reminder went to Flat B only (not paid Flat A) and second run created 0 duplicates
  if exists (
       select 1 from public.notifications
       where type = 'pending_reminder'
         and user_id = v_member_b_id
         and event_key = 'reminder:test:p8:jan:' || v_flat_b::text
     )
     and not exists (
       select 1 from public.notifications
       where type = 'pending_reminder'
         and user_id = v_member_a_id
         and event_key = 'reminder:test:p8:jan:' || v_flat_a::text
     )
     and (v_rem2->>'sent_count')::int = 0 then
    v_passes := v_passes + 1;
    raise notice 'PASS: pending reminder targeted owing flat only and prevented duplicates';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: reminder check failed (rem1=%, rem2=%)', v_rem1, v_rem2;
  end if;

  -- 8. Privacy checks as Member A
  perform set_config('request.jwt.claim.sub', v_member_a_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_member_a_id::text, 'role', 'authenticated')::text, true);
  set local role authenticated;

  select count(*) into v_count from public.notifications where user_id <> v_member_a_id;
  if v_count = 0 then
    v_passes := v_passes + 1;
    raise notice 'PASS: member A cannot read other users notifications';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: member A read % other users notifications', v_count;
  end if;

  v_blocked := false;
  begin
    insert into public.notifications (user_id, type, title, body, event_key)
    values (v_member_a_id, 'announcement_published', 'Fake', 'Fake', 'fake:key');
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if v_blocked then
    v_passes := v_passes + 1;
    raise notice 'PASS: member cannot insert notifications directly';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: member inserted notification directly';
  end if;

  v_blocked := false;
  begin
    update public.notifications set title = 'Tampered' where user_id = v_member_a_id;
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if v_blocked then
    v_passes := v_passes + 1;
    raise notice 'PASS: member cannot edit notification content directly';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: member edited notification content directly';
  end if;

  -- Member A can mark all own notifications read via RPC
  perform public.mark_all_notifications_read();
  select count(*) into v_count from public.notifications where user_id = v_member_a_id and read_at is null;
  if v_count = 0 then
    v_passes := v_passes + 1;
    raise notice 'PASS: member A marked own notifications as read via RPC';
  else
    v_failures := v_failures + 1;
    raise notice 'FAIL: member A still has % unread notifications', v_count;
  end if;

  reset role;

  raise notice 'SUMMARY: % passed, % failed', v_passes, v_failures;
  if v_failures > 0 then
    raise exception 'Phase 8 SQL tests failed with % failure(s)', v_failures;
  end if;
end;
$$;

rollback;
