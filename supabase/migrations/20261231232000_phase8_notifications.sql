-- Phase 8: In-app notifications, announcements, settings switch, and Supabase Cron jobs.
-- No push notifications. Skipped events when notifications_enabled = false are never sent later.

-- 1. Settings switch: "Send notifications" (OFF by default).
alter table public.society_settings
  add column notifications_enabled boolean not null default false;

-- 2. announcements (admin manages; active members read published only; no hard deletes).
create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (btrim(title) <> ''),
  body text not null check (btrim(body) <> ''),
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  published_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index announcements_status_published_idx
  on public.announcements (status, published_at desc, created_at desc);

create trigger announcements_set_updated_at
  before update on public.announcements
  for each row execute function public.set_updated_at();

create trigger announcements_prevent_hard_delete
  before delete on public.announcements
  for each row execute function public.prevent_hard_delete();

create trigger announcements_audit
  after insert or update or delete on public.announcements
  for each row execute function public.write_audit_log();

revoke all on public.announcements from public, anon, authenticated;
grant select, insert, update on public.announcements to authenticated;

alter table public.announcements enable row level security;

create policy announcements_select_admin_or_published
  on public.announcements
  for select
  to authenticated
  using (
    public.is_admin()
    or (public.is_active_user() and status = 'published')
  );

create policy announcements_insert_admin
  on public.announcements
  for insert
  to authenticated
  with check (public.is_admin());

create policy announcements_update_admin
  on public.announcements
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 3. notifications (unique event_key per user; users can read own only; never create/edit/delete directly).
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete restrict,
  type text not null check (
    type in (
      'payment_recorded',
      'payment_voided',
      'payment_reversed',
      'expense_added',
      'expense_edited',
      'expense_voided',
      'charge_generated',
      'announcement_published',
      'pending_reminder'
    )
  ),
  title text not null check (btrim(title) <> ''),
  body text not null check (btrim(body) <> ''),
  link text,
  event_key text not null check (btrim(event_key) <> ''),
  read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, event_key)
);

create index notifications_user_created_idx
  on public.notifications (user_id, created_at desc);

create index notifications_user_unread_idx
  on public.notifications (user_id)
  where read_at is null;

create trigger notifications_prevent_hard_delete
  before delete on public.notifications
  for each row execute function public.prevent_hard_delete();

create trigger notifications_audit
  after insert or update or delete on public.notifications
  for each row execute function public.write_audit_log();

-- Strictly read-only SELECT from the app; marking read uses SECURITY DEFINER RPCs below.
revoke all on public.notifications from public, anon, authenticated;
grant select on public.notifications to authenticated;

alter table public.notifications enable row level security;

create policy notifications_select_own
  on public.notifications
  for select
  to authenticated
  using (public.is_active_user() and user_id = auth.uid());

-- 4. scheduled_job_runs (admin-only audit log of cron job executions).
create table public.scheduled_job_runs (
  id uuid primary key default gen_random_uuid(),
  job_name text not null,
  run_date_ist date not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null check (status in ('running', 'success', 'failed')),
  details jsonb,
  error_message text,
  created_at timestamptz not null default now()
);

create index scheduled_job_runs_job_created_idx
  on public.scheduled_job_runs (job_name, created_at desc);

revoke all on public.scheduled_job_runs from public, anon, authenticated;
grant select on public.scheduled_job_runs to authenticated;

alter table public.scheduled_job_runs enable row level security;

create policy scheduled_job_runs_select_admin
  on public.scheduled_job_runs
  for select
  to authenticated
  using (public.is_admin());

-- 5. Internal notification helpers (never callable directly by app users).
create or replace function public._notifications_enabled()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (select s.notifications_enabled from public.society_settings s where s.id = 1),
    false
  );
$$;

revoke all on function public._notifications_enabled() from public, anon, authenticated;

create or replace function public._notify_flat_current_resident(
  p_flat_id uuid,
  p_type text,
  p_title text,
  p_body text,
  p_link text,
  p_event_key text
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_inserted integer := 0;
begin
  if not public._notifications_enabled() then
    return 0;
  end if;

  insert into public.notifications (user_id, type, title, body, link, event_key)
  select
    fr.profile_id,
    p_type,
    p_title,
    p_body,
    p_link,
    p_event_key
  from public.flat_residents fr
  join public.profiles p on p.id = fr.profile_id
  where fr.flat_id = p_flat_id
    and fr.to_date is null
    and p.is_active = true
  on conflict (user_id, event_key) do nothing;

  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$$;

revoke all on function public._notify_flat_current_resident(uuid, text, text, text, text, text) from public, anon, authenticated;

create or replace function public._notify_all_active_members(
  p_type text,
  p_title text,
  p_body text,
  p_link text,
  p_event_key text
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_inserted integer := 0;
begin
  if not public._notifications_enabled() then
    return 0;
  end if;

  insert into public.notifications (user_id, type, title, body, link, event_key)
  select
    p.id,
    p_type,
    p_title,
    p_body,
    p_link,
    p_event_key
  from public.profiles p
  where p.role = 'member'
    and p.is_active = true
  on conflict (user_id, event_key) do nothing;

  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$$;

revoke all on function public._notify_all_active_members(text, text, text, text, text) from public, anon, authenticated;

-- 6. Event triggers (same transaction as the database change).

-- Payments: recorded, voided, or reversed -> current resident of that flat only.
create or replace function public.notify_payment_event()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_amount_text text;
begin
  if not public._notifications_enabled() then
    return new;
  end if;

  v_amount_text := '₹' || to_char(new.amount, 'FM999999990.00');

  if tg_op = 'INSERT' then
    if new.entry_kind = 'reversal' then
      perform public._notify_flat_current_resident(
        new.flat_id,
        'payment_reversed',
        'Payment reversal recorded',
        'A reversal of ' || v_amount_text || ' (' || new.receipt_no || ') was recorded on ' || to_char(new.paid_on, 'YYYY-MM-DD') || '.',
        '/member/payments/' || new.id::text || '/receipt',
        'payment:reversed:' || new.id::text
      );
    else
      perform public._notify_flat_current_resident(
        new.flat_id,
        'payment_recorded',
        'Payment received',
        'We received ' || v_amount_text || ' (Receipt ' || new.receipt_no || ') on ' || to_char(new.paid_on, 'YYYY-MM-DD') || '.',
        '/member/payments/' || new.id::text || '/receipt',
        'payment:recorded:' || new.id::text
      );
    end if;
  elsif tg_op = 'UPDATE' and old.status = 'active' and new.status = 'void' then
    perform public._notify_flat_current_resident(
      new.flat_id,
      'payment_voided',
      'Payment voided',
      'Payment ' || new.receipt_no || ' (' || v_amount_text || ') was voided. Reason: ' || coalesce(new.void_reason, 'Not specified') || '.',
      '/member/payments/' || new.id::text || '/receipt',
      'payment:voided:' || new.id::text
    );
  end if;

  return new;
end;
$$;

revoke all on function public.notify_payment_event() from public, anon, authenticated;

create trigger payments_notify
  after insert or update on public.payments
  for each row execute function public.notify_payment_event();

-- Expenses: added, edited, or voided -> all active members.
create or replace function public.notify_expense_event()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_amount_text text;
  v_month text;
begin
  if not public._notifications_enabled() then
    return new;
  end if;

  v_amount_text := '₹' || to_char(new.amount, 'FM999999990.00');
  v_month := to_char(new.expense_date, 'YYYY-MM');

  if tg_op = 'INSERT' then
    perform public._notify_all_active_members(
      'expense_added',
      'New expense recorded',
      new.title || ' — ' || v_amount_text || ' on ' || to_char(new.expense_date, 'YYYY-MM-DD') || '.',
      '/member/expenses?month=' || v_month,
      'expense:added:' || new.id::text
    );
  elsif tg_op = 'UPDATE' then
    if old.status = 'active' and new.status = 'void' then
      perform public._notify_all_active_members(
        'expense_voided',
        'Expense voided',
        'Expense "' || new.title || '" (' || v_amount_text || ') was voided.',
        '/member/expenses?month=' || v_month,
        'expense:voided:' || new.id::text
      );
    elsif old.title is distinct from new.title
       or old.category_id is distinct from new.category_id
       or old.amount is distinct from new.amount
       or old.expense_date is distinct from new.expense_date
       or old.method is distinct from new.method
       or old.description is distinct from new.description
       or old.receipt_path is distinct from new.receipt_path
    then
      perform public._notify_all_active_members(
        'expense_edited',
        'Expense updated',
        'Expense "' || new.title || '" was updated to ' || v_amount_text || '.',
        '/member/expenses?month=' || v_month,
        'expense:edited:' || new.id::text || ':' || to_char(new.updated_at, 'YYYYMMDDHH24MISSUS')
      );
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.notify_expense_event() from public, anon, authenticated;

create trigger expenses_notify
  after insert or update on public.expenses
  for each row execute function public.notify_expense_event();

-- Monthly charge generated -> current resident of that flat only.
create or replace function public.notify_charge_event()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_amount_text text;
begin
  if new.type <> 'monthly' or not public._notifications_enabled() then
    return new;
  end if;

  v_amount_text := '₹' || to_char(new.amount, 'FM999999990.00');

  perform public._notify_flat_current_resident(
    new.flat_id,
    'charge_generated',
    'Maintenance due for ' || to_char(new.period, 'YYYY-MM'),
    'Monthly maintenance of ' || v_amount_text || ' is due on ' || to_char(new.due_date, 'YYYY-MM-DD') || '.',
    '/member?month=' || to_char(new.period, 'YYYY-MM'),
    'charge:monthly:' || new.id::text
  );

  return new;
end;
$$;

revoke all on function public.notify_charge_event() from public, anon, authenticated;

create trigger maintenance_charges_notify
  after insert on public.maintenance_charges
  for each row execute function public.notify_charge_event();

-- Announcement published -> all active members.
create or replace function public.notify_announcement_event()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public._notifications_enabled() then
    return new;
  end if;

  if new.status = 'published' and (tg_op = 'INSERT' or old.status is distinct from 'published') then
    perform public._notify_all_active_members(
      'announcement_published',
      'Announcement: ' || new.title,
      left(new.body, 180),
      '/member',
      'announcement:published:' || new.id::text
    );
  end if;

  return new;
end;
$$;

revoke all on function public.notify_announcement_event() from public, anon, authenticated;

create trigger announcements_notify
  after insert or update on public.announcements
  for each row execute function public.notify_announcement_event();

-- 7. Mark read RPCs (users can ONLY update read_at on their own notifications).
create or replace function public.mark_notification_read(p_notification_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_updated integer := 0;
begin
  if not public.is_active_user() then
    raise exception 'Active login required.' using errcode = '42501';
  end if;

  update public.notifications
  set read_at = coalesce(read_at, now())
  where id = p_notification_id
    and user_id = auth.uid();

  get diagnostics v_updated = row_count;
  return v_updated > 0;
end;
$$;

revoke all on function public.mark_notification_read(uuid) from public, anon;
grant execute on function public.mark_notification_read(uuid) to authenticated;

create or replace function public.mark_all_notifications_read()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_updated integer := 0;
begin
  if not public.is_active_user() then
    raise exception 'Active login required.' using errcode = '42501';
  end if;

  update public.notifications
  set read_at = now()
  where user_id = auth.uid()
    and read_at is null;

  get diagnostics v_updated = row_count;
  return v_updated;
end;
$$;

revoke all on function public.mark_all_notifications_read() from public, anon;
grant execute on function public.mark_all_notifications_read() to authenticated;

-- 8. Pending reminders preview & send (only active residents of flats owing money).
create or replace function public.get_pending_reminder_preview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_enabled boolean := public._notifications_enabled();
  v_recipients jsonb;
begin
  if not public.is_admin() then
    raise exception 'Only an active admin can preview pending reminders.' using errcode = '42501';
  end if;

  with flat_pending as (
    select
      f.id as flat_id,
      f.flat_number,
      coalesce(
        sum(
          greatest(
            c.amount - coalesce(
              (
                select sum(pa.amount)
                from public.payment_allocations pa
                where pa.charge_id = c.id
                  and not pa.is_reversed
              ),
              0.00
            ),
            0.00
          )
        ),
        0.00
      )::numeric(12,2) as pending
    from public.flats f
    join public.maintenance_charges c on c.flat_id = f.id
    where f.is_active = true
    group by f.id, f.flat_number
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'flat_id', fp.flat_id,
        'flat_number', fp.flat_number,
        'resident_name', p.full_name,
        'pending', fp.pending
      )
      order by fp.flat_number asc
    ),
    '[]'::jsonb
  )
  into v_recipients
  from flat_pending fp
  join public.flat_residents fr on fr.flat_id = fp.flat_id and fr.to_date is null
  join public.profiles p on p.id = fr.profile_id and p.is_active = true
  where fp.pending > 0.00;

  return jsonb_build_object(
    'notifications_enabled', v_enabled,
    'recipients', v_recipients
  );
end;
$$;

revoke all on function public.get_pending_reminder_preview() from public, anon;
grant execute on function public.get_pending_reminder_preview() to authenticated;

create or replace function public._send_pending_reminders_internal(p_event_tag text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row record;
  v_sent integer := 0;
  v_checked integer := 0;
  v_enabled boolean := public._notifications_enabled();
begin
  if not v_enabled then
    return jsonb_build_object(
      'notifications_enabled', false,
      'flats_pending', 0,
      'sent_count', 0,
      'event_tag', p_event_tag
    );
  end if;

  for v_row in
    with flat_pending as (
      select
        f.id as flat_id,
        f.flat_number,
        coalesce(
          sum(
            greatest(
              c.amount - coalesce(
                (
                  select sum(pa.amount)
                  from public.payment_allocations pa
                  where pa.charge_id = c.id
                    and not pa.is_reversed
                ),
                0.00
              ),
              0.00
            )
          ),
          0.00
        )::numeric(12,2) as pending
      from public.flats f
      join public.maintenance_charges c on c.flat_id = f.id
      where f.is_active = true
      group by f.id, f.flat_number
    )
    select fp.flat_id, fp.flat_number, fp.pending
    from flat_pending fp
    where fp.pending > 0.00
    order by fp.flat_number asc
  loop
    v_checked := v_checked + 1;
    v_sent := v_sent + public._notify_flat_current_resident(
      v_row.flat_id,
      'pending_reminder',
      'Maintenance payment reminder',
      'Flat ' || v_row.flat_number || ' has pending maintenance dues of ₹' || to_char(v_row.pending, 'FM999999990.00') || '.',
      '/member',
      'reminder:' || p_event_tag || ':' || v_row.flat_id::text
    );
  end loop;

  return jsonb_build_object(
    'notifications_enabled', true,
    'flats_pending', v_checked,
    'sent_count', v_sent,
    'event_tag', p_event_tag
  );
end;
$$;

revoke all on function public._send_pending_reminders_internal(text) from public, anon, authenticated;

create or replace function public.send_pending_reminders(p_event_tag text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tag text;
begin
  if not public.is_admin() then
    raise exception 'Only an active admin can send reminders.' using errcode = '42501';
  end if;

  v_tag := coalesce(
    nullif(btrim(p_event_tag), ''),
    'manual:' || to_char((now() at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD')
  );

  return public._send_pending_reminders_internal(v_tag);
end;
$$;

revoke all on function public.send_pending_reminders(text) from public, anon;
grant execute on function public.send_pending_reminders(text) to authenticated;

-- 9. Internal charge generator so pg_cron can run it safely without an auth.uid().
create or replace function public._generate_monthly_charges_internal(
  p_month date,
  p_actor_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_due_day smallint;
  v_period date;
  v_due_date date;
  v_flat record;
  v_inserted_id uuid;
  v_created_count integer := 0;
  v_skipped_count integer := 0;
  v_advance_applied numeric(12,2) := 0.00;
begin
  if p_month is null then
    raise exception 'Month is required.' using errcode = '22023';
  end if;

  select due_day
  into v_due_day
  from public.society_settings
  where id = 1;

  if not found or v_due_day is null then
    raise exception 'Set the due day in Society Settings before generating charges.' using errcode = '22023';
  end if;

  v_period := date_trunc('month', p_month)::date;
  v_due_date := v_period + (v_due_day - 1);

  for v_flat in
    select id, monthly_amount
    from public.flats
    where is_active = true
    order by flat_number asc
    for update
  loop
    v_inserted_id := null;

    insert into public.maintenance_charges (
      flat_id,
      period,
      type,
      amount,
      due_date,
      created_by
    ) values (
      v_flat.id,
      v_period,
      'monthly',
      v_flat.monthly_amount,
      v_due_date,
      p_actor_id
    )
    on conflict (flat_id, period, type) do nothing
    returning id into v_inserted_id;

    if v_inserted_id is not null then
      v_created_count := v_created_count + 1;
      v_advance_applied := v_advance_applied + public._apply_flat_advance(v_flat.id);
    else
      v_skipped_count := v_skipped_count + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'period', v_period,
    'due_date', v_due_date,
    'created_count', v_created_count,
    'skipped_count', v_skipped_count,
    'advance_applied', v_advance_applied
  );
end;
$$;

revoke all on function public._generate_monthly_charges_internal(date, uuid) from public, anon, authenticated;

create or replace function public.generate_monthly_charges(p_month date)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'Only an active admin can generate monthly charges.' using errcode = '42501';
  end if;

  return public._generate_monthly_charges_internal(p_month, auth.uid());
end;
$$;

-- 10. Scheduled job wrappers (Asia/Kolkata) with execution logging in scheduled_job_runs.
create or replace function public.run_scheduled_monthly_charges()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_today_ist date := (now() at time zone 'Asia/Kolkata')::date;
  v_run_id uuid;
  v_result jsonb;
begin
  -- Run charge generation only on the 1st of each month (IST).
  if extract(day from v_today_ist) <> 1 then
    return;
  end if;

  insert into public.scheduled_job_runs (job_name, run_date_ist, status)
  values ('generate_monthly_charges', v_today_ist, 'running')
  returning id into v_run_id;

  begin
    v_result := public._generate_monthly_charges_internal(
      date_trunc('month', v_today_ist)::date,
      null
    );

    update public.scheduled_job_runs
    set status = 'success', finished_at = now(), details = v_result
    where id = v_run_id;
  exception when others then
    update public.scheduled_job_runs
    set status = 'failed', finished_at = now(), error_message = sqlerrm
    where id = v_run_id;
  end;
end;
$$;

revoke all on function public.run_scheduled_monthly_charges() from public, anon, authenticated;

create or replace function public.run_scheduled_pending_reminders()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_today_ist date := (now() at time zone 'Asia/Kolkata')::date;
  v_due_day smallint;
  v_month_start date := date_trunc('month', v_today_ist)::date;
  v_due_date_this_month date;
  v_due_date_next_month date;
  v_tag text := null;
  v_run_id uuid;
  v_result jsonb;
begin
  select due_day into v_due_day
  from public.society_settings
  where id = 1;

  if not found or v_due_day is null then
    return;
  end if;

  v_due_date_this_month := v_month_start + (v_due_day - 1);
  v_due_date_next_month := (v_month_start + interval '1 month')::date + (v_due_day - 1);

  if v_today_ist = (v_due_date_this_month - 3) then
    v_tag := 'auto:' || to_char(v_month_start, 'YYYY-MM') || ':pre3';
  elsif v_today_ist = (v_due_date_next_month - 3) then
    v_tag := 'auto:' || to_char((v_month_start + interval '1 month')::date, 'YYYY-MM') || ':pre3';
  elsif v_today_ist = (v_due_date_this_month + 3) then
    v_tag := 'auto:' || to_char(v_month_start, 'YYYY-MM') || ':post3';
  else
    return;
  end if;

  insert into public.scheduled_job_runs (job_name, run_date_ist, status)
  values ('pending_reminders', v_today_ist, 'running')
  returning id into v_run_id;

  begin
    v_result := public._send_pending_reminders_internal(v_tag);

    update public.scheduled_job_runs
    set status = 'success', finished_at = now(), details = v_result
    where id = v_run_id;
  exception when others then
    update public.scheduled_job_runs
    set status = 'failed', finished_at = now(), error_message = sqlerrm
    where id = v_run_id;
  end;
end;
$$;

revoke all on function public.run_scheduled_pending_reminders() from public, anon, authenticated;

-- 11. Register pg_cron schedules when pg_cron is available (safe on local Postgres without it).
do $$
begin
  begin
    create extension if not exists pg_cron with schema extensions;
  exception when others then
    null;
  end;

  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid)
    from cron.job
    where jobname in ('society_monthly_charges_ist', 'society_pending_reminders_ist');

    -- 00:35 UTC = 06:05 IST daily (function acts on IST day 1 only)
    perform cron.schedule(
      'society_monthly_charges_ist',
      '35 0 * * *',
      'select public.run_scheduled_monthly_charges();'
    );

    -- 03:30 UTC = 09:00 IST daily (function acts on due_day - 3 and due_day + 3)
    perform cron.schedule(
      'society_pending_reminders_ist',
      '30 3 * * *',
      'select public.run_scheduled_pending_reminders();'
    );
  end if;
exception when others then
  raise notice 'Skipping pg_cron schedule registration: %', sqlerrm;
end;
$$;
