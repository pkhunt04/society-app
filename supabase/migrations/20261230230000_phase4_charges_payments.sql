-- Phase 4: Maintenance charges, payments, allocations, and transactional billing functions

-- 1. Sequential receipt numbers (e.g. RCP-000001).
create sequence if not exists public.receipt_number_seq
  start with 1
  increment by 1;

-- 2. maintenance_charges
create table public.maintenance_charges (
  id uuid primary key default gen_random_uuid(),
  flat_id uuid not null references public.flats(id) on delete restrict,
  period date not null check (extract(day from period) = 1),
  type text not null check (type in ('monthly', 'arrears')),
  amount numeric(12,2) not null check (amount > 0),
  due_date date not null,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (flat_id, period, type)
);

create index maintenance_charges_flat_due_idx
  on public.maintenance_charges (flat_id, due_date, period);

create index maintenance_charges_period_idx
  on public.maintenance_charges (period);

-- 3. payments
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  flat_id uuid not null references public.flats(id) on delete restrict,
  amount numeric(12,2) not null check (amount > 0),
  paid_on date not null,
  method text not null check (method in ('cash', 'upi', 'bank_transfer', 'cheque')),
  reference_no text,
  receipt_no text not null unique,
  status text not null default 'active' check (status in ('active', 'void')),
  void_reason text,
  voided_at timestamptz,
  voided_by uuid,
  recorded_by uuid,
  request_id uuid not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'void' or btrim(coalesce(void_reason, '')) <> '')
);

create index payments_flat_paid_idx
  on public.payments (flat_id, paid_on, created_at);

create index payments_status_idx
  on public.payments (status);

-- 4. payment_allocations (reversed rows kept for audit history; never deleted)
create table public.payment_allocations (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments(id) on delete restrict,
  charge_id uuid not null references public.maintenance_charges(id) on delete restrict,
  amount numeric(12,2) not null check (amount > 0),
  is_reversed boolean not null default false,
  reversed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index payment_allocations_payment_active_idx
  on public.payment_allocations (payment_id)
  where not is_reversed;

create index payment_allocations_charge_active_idx
  on public.payment_allocations (charge_id)
  where not is_reversed;

-- Triggers: updated_at, no hard deletes, and audit_log
create trigger maintenance_charges_set_updated_at
  before update on public.maintenance_charges
  for each row execute function public.set_updated_at();

create trigger payments_set_updated_at
  before update on public.payments
  for each row execute function public.set_updated_at();

create trigger payment_allocations_set_updated_at
  before update on public.payment_allocations
  for each row execute function public.set_updated_at();

create trigger maintenance_charges_prevent_hard_delete
  before delete on public.maintenance_charges
  for each row execute function public.prevent_hard_delete();

create trigger payments_prevent_hard_delete
  before delete on public.payments
  for each row execute function public.prevent_hard_delete();

create trigger payment_allocations_prevent_hard_delete
  before delete on public.payment_allocations
  for each row execute function public.prevent_hard_delete();

create trigger maintenance_charges_audit
  after insert or update or delete on public.maintenance_charges
  for each row execute function public.write_audit_log();

create trigger payments_audit
  after insert or update or delete on public.payments
  for each row execute function public.write_audit_log();

create trigger payment_allocations_audit
  after insert or update or delete on public.payment_allocations
  for each row execute function public.write_audit_log();

-- Lockdown: nobody can write directly to these tables from the app.
revoke all on public.maintenance_charges from public, anon, authenticated;
revoke all on public.payments from public, anon, authenticated;
revoke all on public.payment_allocations from public, anon, authenticated;
revoke all on sequence public.receipt_number_seq from public, anon, authenticated;

grant select on public.maintenance_charges to authenticated;
grant select on public.payments to authenticated;
grant select on public.payment_allocations to authenticated;

-- Enable RLS on all 3 tables.
alter table public.maintenance_charges enable row level security;
alter table public.payments enable row level security;
alter table public.payment_allocations enable row level security;

-- Read policies:
-- - Active admin reads everything.
-- - Active member reads only their own flat's records from their move-in date.
-- - Inactive users and logged-out visitors read nothing.
create policy maintenance_charges_select_admin_or_member
  on public.maintenance_charges
  for select
  to authenticated
  using (
    public.is_admin()
    or (
      public.is_active_user()
      and exists (
        select 1
        from public.flat_residents fr
        where fr.flat_id = maintenance_charges.flat_id
          and fr.profile_id = auth.uid()
          and maintenance_charges.period >= date_trunc('month', fr.from_date)::date
          and (
            fr.to_date is null
            or maintenance_charges.period <= date_trunc('month', fr.to_date)::date
          )
      )
    )
  );

create policy payments_select_admin_or_member
  on public.payments
  for select
  to authenticated
  using (
    public.is_admin()
    or (
      public.is_active_user()
      and exists (
        select 1
        from public.flat_residents fr
        where fr.flat_id = payments.flat_id
          and fr.profile_id = auth.uid()
          and payments.paid_on >= fr.from_date
          and (fr.to_date is null or payments.paid_on <= fr.to_date)
      )
    )
  );

create policy payment_allocations_select_admin_or_member
  on public.payment_allocations
  for select
  to authenticated
  using (
    public.is_admin()
    or (
      public.is_active_user()
      and exists (
        select 1
        from public.payments p
        join public.maintenance_charges c on c.id = payment_allocations.charge_id
        join public.flat_residents fr on fr.flat_id = p.flat_id and fr.flat_id = c.flat_id
        where p.id = payment_allocations.payment_id
          and fr.profile_id = auth.uid()
          and p.paid_on >= fr.from_date
          and (fr.to_date is null or p.paid_on <= fr.to_date)
          and c.period >= date_trunc('month', fr.from_date)::date
          and (
            fr.to_date is null
            or c.period <= date_trunc('month', fr.to_date)::date
          )
      )
    )
  );

-- Internal helper: allocate any unallocated balance from active payments on a flat
-- to unpaid/partially paid charges, oldest due first.
-- Caller MUST hold a row lock on public.flats (FOR UPDATE) for p_flat_id.
create or replace function public._apply_flat_advance(p_flat_id uuid)
returns numeric
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_payment record;
  v_charge record;
  v_pay_remaining numeric(12,2);
  v_charge_remaining numeric(12,2);
  v_alloc_amount numeric(12,2);
  v_total_allocated numeric(12,2) := 0.00;
begin
  for v_payment in
    select
      p.id,
      round(
        p.amount - coalesce(
          (
            select sum(pa.amount)
            from public.payment_allocations pa
            where pa.payment_id = p.id
              and not pa.is_reversed
          ),
          0.00
        ),
        2
      )::numeric(12,2) as remaining
    from public.payments p
    where p.flat_id = p_flat_id
      and p.status = 'active'
    order by p.paid_on asc, p.created_at asc, p.id asc
  loop
    v_pay_remaining := v_payment.remaining;
    if v_pay_remaining <= 0.00 then
      continue;
    end if;

    for v_charge in
      select
        c.id,
        round(
          c.amount - coalesce(
            (
              select sum(pa.amount)
              from public.payment_allocations pa
              where pa.charge_id = c.id
                and not pa.is_reversed
            ),
            0.00
          ),
          2
        )::numeric(12,2) as remaining
      from public.maintenance_charges c
      where c.flat_id = p_flat_id
      order by
        c.due_date asc,
        c.period asc,
        case when c.type = 'arrears' then 0 else 1 end asc,
        c.created_at asc,
        c.id asc
    loop
      exit when v_pay_remaining <= 0.00;

      v_charge_remaining := v_charge.remaining;
      if v_charge_remaining <= 0.00 then
        continue;
      end if;

      v_alloc_amount := least(v_pay_remaining, v_charge_remaining);
      if v_alloc_amount > 0.00 then
        insert into public.payment_allocations (
          payment_id,
          charge_id,
          amount,
          is_reversed
        ) values (
          v_payment.id,
          v_charge.id,
          v_alloc_amount,
          false
        );

        v_pay_remaining := v_pay_remaining - v_alloc_amount;
        v_total_allocated := v_total_allocated + v_alloc_amount;
      end if;
    end loop;
  end loop;

  return v_total_allocated;
end;
$$;

revoke all on function public._apply_flat_advance(uuid) from public, anon, authenticated;

-- 5. generate_monthly_charges(month): one charge per active flat using its own amount.
create or replace function public.generate_monthly_charges(p_month date)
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
  if not public.is_admin() then
    raise exception 'Only an active admin can generate monthly charges.' using errcode = '42501';
  end if;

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
      auth.uid()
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

revoke all on function public.generate_monthly_charges(date) from public, anon;
grant execute on function public.generate_monthly_charges(date) to authenticated;

-- 6. add_arrears(flat_id, amount, as_of_date): old dues from the paper register.
create or replace function public.add_arrears(
  p_flat_id uuid,
  p_amount numeric,
  p_as_of_date date
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_period date;
  v_amount numeric(12,2);
  v_charge_id uuid;
  v_advance_applied numeric(12,2);
begin
  if not public.is_admin() then
    raise exception 'Only an active admin can add arrears.' using errcode = '42501';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'Arrears amount must be greater than 0.' using errcode = '22023';
  end if;

  if p_as_of_date is null then
    raise exception 'As-of date is required.' using errcode = '22023';
  end if;

  perform 1 from public.flats where id = p_flat_id for update;
  if not found then
    raise exception 'Flat not found.' using errcode = 'P0002';
  end if;

  v_amount := round(p_amount, 2)::numeric(12,2);
  v_period := date_trunc('month', p_as_of_date)::date;

  begin
    insert into public.maintenance_charges (
      flat_id,
      period,
      type,
      amount,
      due_date,
      created_by
    ) values (
      p_flat_id,
      v_period,
      'arrears',
      v_amount,
      p_as_of_date,
      auth.uid()
    )
    returning id into v_charge_id;
  exception when unique_violation then
    raise exception 'Arrears for this flat and month already exist.' using errcode = '23505';
  end;

  v_advance_applied := public._apply_flat_advance(p_flat_id);

  return jsonb_build_object(
    'charge_id', v_charge_id,
    'period', v_period,
    'due_date', p_as_of_date,
    'amount', v_amount,
    'advance_applied', v_advance_applied
  );
end;
$$;

revoke all on function public.add_arrears(uuid, numeric, date) from public, anon;
grant execute on function public.add_arrears(uuid, numeric, date) to authenticated;

-- 7. record_payment(...): lock flat, enforce idempotency, allocate oldest due first.
create or replace function public.record_payment(
  p_flat_id uuid,
  p_amount numeric,
  p_paid_on date,
  p_method text,
  p_reference_no text,
  p_request_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_amount numeric(12,2);
  v_existing public.payments%rowtype;
  v_receipt_no text;
  v_payment_id uuid;
  v_allocated_for_payment numeric(12,2);
  v_advance_remaining numeric(12,2);
begin
  if not public.is_admin() then
    raise exception 'Only an active admin can record payments.' using errcode = '42501';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'Payment amount must be greater than 0.' using errcode = '22023';
  end if;

  if p_paid_on is null then
    raise exception 'Payment date is required.' using errcode = '22023';
  end if;

  if p_method not in ('cash', 'upi', 'bank_transfer', 'cheque') then
    raise exception 'Invalid payment method.' using errcode = '22023';
  end if;

  if p_request_id is null then
    raise exception 'Request ID is required.' using errcode = '22023';
  end if;

  -- Lock the flat row so two concurrent payments cannot allocate the same due.
  perform 1 from public.flats where id = p_flat_id for update;
  if not found then
    raise exception 'Flat not found.' using errcode = 'P0002';
  end if;

  -- Idempotency check before touching the receipt sequence.
  select * into v_existing
  from public.payments
  where request_id = p_request_id;

  if found then
    select coalesce(sum(amount), 0.00)::numeric(12,2)
    into v_allocated_for_payment
    from public.payment_allocations
    where payment_id = v_existing.id
      and not is_reversed;

    v_advance_remaining := round(v_existing.amount - v_allocated_for_payment, 2)::numeric(12,2);

    return jsonb_build_object(
      'payment_id', v_existing.id,
      'receipt_no', v_existing.receipt_no,
      'amount', v_existing.amount,
      'allocated_amount', v_allocated_for_payment,
      'advance_remaining', v_advance_remaining,
      'duplicate', true
    );
  end if;

  v_amount := round(p_amount, 2)::numeric(12,2);
  v_receipt_no := 'RCP-' || lpad(nextval('public.receipt_number_seq')::text, 6, '0');

  insert into public.payments (
    flat_id,
    amount,
    paid_on,
    method,
    reference_no,
    receipt_no,
    status,
    recorded_by,
    request_id
  ) values (
    p_flat_id,
    v_amount,
    p_paid_on,
    p_method,
    nullif(btrim(coalesce(p_reference_no, '')), ''),
    v_receipt_no,
    'active',
    auth.uid(),
    p_request_id
  )
  returning id into v_payment_id;

  perform public._apply_flat_advance(p_flat_id);

  select coalesce(sum(amount), 0.00)::numeric(12,2)
  into v_allocated_for_payment
  from public.payment_allocations
  where payment_id = v_payment_id
    and not is_reversed;

  v_advance_remaining := round(v_amount - v_allocated_for_payment, 2)::numeric(12,2);

  return jsonb_build_object(
    'payment_id', v_payment_id,
    'receipt_no', v_receipt_no,
    'amount', v_amount,
    'allocated_amount', v_allocated_for_payment,
    'advance_remaining', v_advance_remaining,
    'duplicate', false
  );
end;
$$;

revoke all on function public.record_payment(uuid, numeric, date, text, text, uuid) from public, anon;
grant execute on function public.record_payment(uuid, numeric, date, text, text, uuid) to authenticated;

-- 8. void_payment(payment_id, reason): void with reason, reverse allocations,
--    and replay remaining active payments oldest-due-first so advance is exact.
create or replace function public.void_payment(
  p_payment_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_flat_id uuid;
  v_status text;
  v_replayed_allocated numeric(12,2);
begin
  if not public.is_admin() then
    raise exception 'Only an active admin can void payments.' using errcode = '42501';
  end if;

  if btrim(coalesce(p_reason, '')) = '' then
    raise exception 'A reason is required to void a payment.' using errcode = '22023';
  end if;

  select flat_id into v_flat_id
  from public.payments
  where id = p_payment_id;

  if not found then
    raise exception 'Payment not found.' using errcode = 'P0002';
  end if;

  -- Lock flat first to keep consistent lock ordering across all billing functions.
  perform 1 from public.flats where id = v_flat_id for update;

  select status into v_status
  from public.payments
  where id = p_payment_id
  for update;

  if v_status = 'void' then
    raise exception 'This payment is already void.' using errcode = '22023';
  end if;

  update public.payments
  set
    status = 'void',
    void_reason = btrim(p_reason),
    voided_at = now(),
    voided_by = auth.uid()
  where id = p_payment_id;

  -- Reverse all active allocations on this flat (history stays intact),
  -- then replay remaining active payments in chronological order.
  update public.payment_allocations pa
  set
    is_reversed = true,
    reversed_at = now()
  from public.payments p
  where pa.payment_id = p.id
    and p.flat_id = v_flat_id
    and not pa.is_reversed;

  v_replayed_allocated := public._apply_flat_advance(v_flat_id);

  return jsonb_build_object(
    'payment_id', p_payment_id,
    'flat_id', v_flat_id,
    'status', 'void',
    'replayed_allocated', v_replayed_allocated
  );
end;
$$;

revoke all on function public.void_payment(uuid, text) from public, anon;
grant execute on function public.void_payment(uuid, text) to authenticated;

-- 9. Calculated read functions (status and pending are never stored or typed).
create or replace function public.get_admin_month_summary(p_month date)
returns table (
  flat_id uuid,
  flat_number text,
  due numeric(12,2),
  paid numeric(12,2),
  pending numeric(12,2),
  advance numeric(12,2),
  status text
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_period date;
begin
  if not public.is_admin() then
    raise exception 'Only an active admin can view the monthly summary.' using errcode = '42501';
  end if;

  v_period := date_trunc('month', p_month)::date;

  return query
  with month_charges as (
    select
      c.flat_id,
      coalesce(sum(c.amount), 0.00)::numeric(12,2) as due,
      coalesce(
        sum(
          (
            select coalesce(sum(pa.amount), 0.00)
            from public.payment_allocations pa
            where pa.charge_id = c.id
              and not pa.is_reversed
          )
        ),
        0.00
      )::numeric(12,2) as paid
    from public.maintenance_charges c
    where c.period = v_period
      and c.type = 'monthly'
    group by c.flat_id
  ),
  flat_advances as (
    select
      p.flat_id,
      coalesce(
        sum(
          p.amount - coalesce(
            (
              select sum(pa.amount)
              from public.payment_allocations pa
              where pa.payment_id = p.id
                and not pa.is_reversed
            ),
            0.00
          )
        ),
        0.00
      )::numeric(12,2) as advance
    from public.payments p
    where p.status = 'active'
    group by p.flat_id
  )
  select
    f.id as flat_id,
    f.flat_number,
    coalesce(mc.due, 0.00)::numeric(12,2) as due,
    coalesce(mc.paid, 0.00)::numeric(12,2) as paid,
    greatest(coalesce(mc.due, 0.00) - coalesce(mc.paid, 0.00), 0.00)::numeric(12,2) as pending,
    coalesce(fa.advance, 0.00)::numeric(12,2) as advance,
    case
      when coalesce(mc.due, 0.00) = 0.00 then 'no_charge'
      when coalesce(mc.paid, 0.00) >= mc.due then 'paid'
      when coalesce(mc.paid, 0.00) > 0.00 then 'partially_paid'
      else 'unpaid'
    end as status
  from public.flats f
  left join month_charges mc on mc.flat_id = f.id
  left join flat_advances fa on fa.flat_id = f.id
  where f.is_active = true
  order by f.flat_number asc;
end;
$$;

revoke all on function public.get_admin_month_summary(date) from public, anon;
grant execute on function public.get_admin_month_summary(date) to authenticated;

create or replace function public.get_flat_dues(p_flat_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_charges jsonb;
  v_total_pending numeric(12,2);
  v_advance numeric(12,2);
begin
  if not public.is_admin() then
    raise exception 'Only an active admin can view flat dues.' using errcode = '42501';
  end if;

  with charge_rows as (
    select
      c.id,
      c.period,
      c.type,
      c.due_date,
      c.amount,
      coalesce(
        (
          select sum(pa.amount)
          from public.payment_allocations pa
          where pa.charge_id = c.id
            and not pa.is_reversed
        ),
        0.00
      )::numeric(12,2) as paid
    from public.maintenance_charges c
    where c.flat_id = p_flat_id
  )
  select
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'charge_id', id,
          'period', period,
          'type', type,
          'due_date', due_date,
          'amount', amount,
          'paid', paid,
          'pending', greatest(amount - paid, 0.00)::numeric(12,2),
          'status', case when paid > 0 then 'partially_paid' else 'unpaid' end
        )
        order by
          due_date asc,
          period asc,
          case when type = 'arrears' then 0 else 1 end asc
      ),
      '[]'::jsonb
    ),
    coalesce(sum(greatest(amount - paid, 0.00)), 0.00)::numeric(12,2)
  into v_charges, v_total_pending
  from charge_rows
  where paid < amount;

  select coalesce(
    sum(
      p.amount - coalesce(
        (
          select sum(pa.amount)
          from public.payment_allocations pa
          where pa.payment_id = p.id
            and not pa.is_reversed
        ),
        0.00
      )
    ),
    0.00
  )::numeric(12,2)
  into v_advance
  from public.payments p
  where p.flat_id = p_flat_id
    and p.status = 'active';

  return jsonb_build_object(
    'charges', v_charges,
    'total_pending', v_total_pending,
    'advance_amount', v_advance
  );
end;
$$;

revoke all on function public.get_flat_dues(uuid) from public, anon;
grant execute on function public.get_flat_dues(uuid) to authenticated;

create or replace function public.get_my_flat_pending()
returns numeric
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_flat_id uuid;
  v_from_month date;
  v_pending numeric(12,2);
begin
  if not public.is_active_user() then
    raise exception 'Active login required.' using errcode = '42501';
  end if;

  select fr.flat_id, date_trunc('month', fr.from_date)::date
  into v_flat_id, v_from_month
  from public.flat_residents fr
  where fr.profile_id = auth.uid()
    and fr.to_date is null
  limit 1;

  if not found then
    return 0.00;
  end if;

  select coalesce(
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
  )::numeric(12,2)
  into v_pending
  from public.maintenance_charges c
  where c.flat_id = v_flat_id
    and c.period >= v_from_month;

  return v_pending;
end;
$$;

revoke all on function public.get_my_flat_pending() from public, anon;
grant execute on function public.get_my_flat_pending() to authenticated;
