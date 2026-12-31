-- Phase 7: Reports, sequential month closing with immutable snapshots, and linked reversals.
-- All money math uses numeric(12,2). Never hard delete or reopen closed months from the app.

-- 1. Reversal columns on financial tables (keep amount > 0; reversals use opposite sign in totals).
alter table public.payments
  add column entry_kind text not null default 'entry' check (entry_kind in ('entry', 'reversal')),
  add column reversal_of_id uuid references public.payments(id) on delete restrict,
  add column reversal_reason text,
  add constraint payments_reversal_check check (
    entry_kind <> 'reversal'
    or (reversal_of_id is not null and btrim(coalesce(reversal_reason, '')) <> '')
  );

create unique index payments_one_active_reversal_idx
  on public.payments (reversal_of_id)
  where entry_kind = 'reversal' and status = 'active';

alter table public.expenses
  add column entry_kind text not null default 'entry' check (entry_kind in ('entry', 'reversal')),
  add column reversal_of_id uuid references public.expenses(id) on delete restrict,
  add column reversal_reason text,
  add constraint expenses_reversal_check check (
    entry_kind <> 'reversal'
    or (reversal_of_id is not null and btrim(coalesce(reversal_reason, '')) <> '')
  );

create unique index expenses_one_active_reversal_idx
  on public.expenses (reversal_of_id)
  where entry_kind = 'reversal' and status = 'active';

alter table public.other_income
  add column entry_kind text not null default 'entry' check (entry_kind in ('entry', 'reversal')),
  add column reversal_of_id uuid references public.other_income(id) on delete restrict,
  add column reversal_reason text,
  add constraint other_income_reversal_check check (
    entry_kind <> 'reversal'
    or (reversal_of_id is not null and btrim(coalesce(reversal_reason, '')) <> '')
  );

create unique index other_income_one_active_reversal_idx
  on public.other_income (reversal_of_id)
  where entry_kind = 'reversal' and status = 'active';

alter table public.account_transfers
  add column entry_kind text not null default 'entry' check (entry_kind in ('entry', 'reversal')),
  add column reversal_of_id uuid references public.account_transfers(id) on delete restrict,
  add column reversal_reason text,
  add constraint account_transfers_reversal_check check (
    entry_kind <> 'reversal'
    or (reversal_of_id is not null and btrim(coalesce(reversal_reason, '')) <> '')
  );

create unique index account_transfers_one_active_reversal_idx
  on public.account_transfers (reversal_of_id)
  where entry_kind = 'reversal' and status = 'active';

-- 2. month_closings (append-only immutable snapshots; admin-only SELECT)
create table public.month_closings (
  month date primary key check (extract(day from month) = 1),
  closed_at timestamptz not null default now(),
  closed_by uuid not null,
  snapshot jsonb not null,
  created_at timestamptz not null default now()
);

create or replace function public.prevent_month_closing_mutation()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'Closed months cannot be modified, deleted, or reopened.';
end;
$$;

create trigger month_closings_no_update
  before update on public.month_closings
  for each row execute function public.prevent_month_closing_mutation();

create trigger month_closings_no_delete
  before delete on public.month_closings
  for each row execute function public.prevent_month_closing_mutation();

revoke all on public.month_closings from public, anon, authenticated;
grant select on public.month_closings to authenticated;

alter table public.month_closings enable row level security;

create policy month_closings_select_admin
  on public.month_closings
  for select
  to authenticated
  using (public.is_admin());

-- Helper: check if a date falls inside a closed month.
create or replace function public.is_month_closed(p_date date)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.month_closings mc
    where mc.month = date_trunc('month', p_date)::date
  );
$$;

revoke all on function public.is_month_closed(date) from public, anon;
grant execute on function public.is_month_closed(date) to authenticated;

-- 3. Trigger to refuse INSERT / UPDATE / DELETE dated in any closed month.
create or replace function public.enforce_month_not_closed()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_col text := tg_argv[0];
  v_old_date date;
  v_new_date date;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    execute format('select ($1).%I', v_col) into v_old_date using old;
    if v_old_date is not null and public.is_month_closed(v_old_date) then
      raise exception 'Month % is closed. Record a linked reversal in an open month instead.',
        to_char(v_old_date, 'YYYY-MM')
        using errcode = '22023';
    end if;
  end if;

  if tg_op in ('INSERT', 'UPDATE') then
    execute format('select ($1).%I', v_col) into v_new_date using new;
    if v_new_date is not null and public.is_month_closed(v_new_date) then
      raise exception 'Month % is closed. Changes dated in a closed month are not allowed.',
        to_char(v_new_date, 'YYYY-MM')
        using errcode = '22023';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger maintenance_charges_lock_closed_month
  before insert or update or delete on public.maintenance_charges
  for each row execute function public.enforce_month_not_closed('period');

create trigger payments_lock_closed_month
  before insert or update or delete on public.payments
  for each row execute function public.enforce_month_not_closed('paid_on');

create trigger expenses_lock_closed_month
  before insert or update or delete on public.expenses
  for each row execute function public.enforce_month_not_closed('expense_date');

create trigger other_income_lock_closed_month
  before insert or update or delete on public.other_income
  for each row execute function public.enforce_month_not_closed('received_on');

create trigger account_transfers_lock_closed_month
  before insert or update or delete on public.account_transfers
  for each row execute function public.enforce_month_not_closed('transfer_date');

-- 4. Update _compute_cash_bank to handle signed reversal entries cleanly.
create or replace function public._compute_cash_bank(
  p_cutoff_date date,
  p_inclusive boolean default true
)
returns table (
  cash_balance numeric(12,2),
  bank_balance numeric(12,2)
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_opening_cash numeric(12,2) := 0.00;
  v_opening_bank numeric(12,2) := 0.00;
  v_opening_date date;
  v_pay_cash numeric(12,2) := 0.00;
  v_pay_bank numeric(12,2) := 0.00;
  v_inc_cash numeric(12,2) := 0.00;
  v_inc_bank numeric(12,2) := 0.00;
  v_exp_cash numeric(12,2) := 0.00;
  v_exp_bank numeric(12,2) := 0.00;
  v_tr_cash_delta numeric(12,2) := 0.00;
  v_tr_bank_delta numeric(12,2) := 0.00;
begin
  select opening_cash, opening_bank, opening_date
  into v_opening_cash, v_opening_bank, v_opening_date
  from public.society_settings
  where id = 1;

  if not found or v_opening_date is null then
    return query select 0.00::numeric(12,2), 0.00::numeric(12,2);
    return;
  end if;

  select
    coalesce(sum(case when p.method = 'cash' then (case when p.entry_kind = 'reversal' then -p.amount else p.amount end) else 0.00 end), 0.00)::numeric(12,2),
    coalesce(sum(case when p.method <> 'cash' then (case when p.entry_kind = 'reversal' then -p.amount else p.amount end) else 0.00 end), 0.00)::numeric(12,2)
  into v_pay_cash, v_pay_bank
  from public.payments p
  where p.status = 'active'
    and p.paid_on >= v_opening_date
    and (
      p_cutoff_date is null
      or (p_inclusive and p.paid_on <= p_cutoff_date)
      or (not p_inclusive and p.paid_on < p_cutoff_date)
    );

  select
    coalesce(sum(case when oi.method = 'cash' then (case when oi.entry_kind = 'reversal' then -oi.amount else oi.amount end) else 0.00 end), 0.00)::numeric(12,2),
    coalesce(sum(case when oi.method <> 'cash' then (case when oi.entry_kind = 'reversal' then -oi.amount else oi.amount end) else 0.00 end), 0.00)::numeric(12,2)
  into v_inc_cash, v_inc_bank
  from public.other_income oi
  where oi.status = 'active'
    and oi.received_on >= v_opening_date
    and (
      p_cutoff_date is null
      or (p_inclusive and oi.received_on <= p_cutoff_date)
      or (not p_inclusive and oi.received_on < p_cutoff_date)
    );

  select
    coalesce(sum(case when e.method = 'cash' then (case when e.entry_kind = 'reversal' then -e.amount else e.amount end) else 0.00 end), 0.00)::numeric(12,2),
    coalesce(sum(case when e.method <> 'cash' then (case when e.entry_kind = 'reversal' then -e.amount else e.amount end) else 0.00 end), 0.00)::numeric(12,2)
  into v_exp_cash, v_exp_bank
  from public.expenses e
  where e.status = 'active'
    and e.expense_date >= v_opening_date
    and (
      p_cutoff_date is null
      or (p_inclusive and e.expense_date <= p_cutoff_date)
      or (not p_inclusive and e.expense_date < p_cutoff_date)
    );

  select
    coalesce(sum(
      case
        when t.direction = 'cash_to_bank' then (case when t.entry_kind = 'reversal' then t.amount else -t.amount end)
        else (case when t.entry_kind = 'reversal' then -t.amount else t.amount end)
      end
    ), 0.00)::numeric(12,2),
    coalesce(sum(
      case
        when t.direction = 'cash_to_bank' then (case when t.entry_kind = 'reversal' then -t.amount else t.amount end)
        else (case when t.entry_kind = 'reversal' then t.amount else -t.amount end)
      end
    ), 0.00)::numeric(12,2)
  into v_tr_cash_delta, v_tr_bank_delta
  from public.account_transfers t
  where t.status = 'active'
    and t.transfer_date >= v_opening_date
    and (
      p_cutoff_date is null
      or (p_inclusive and t.transfer_date <= p_cutoff_date)
      or (not p_inclusive and t.transfer_date < p_cutoff_date)
    );

  return query
  select
    (v_opening_cash + v_pay_cash + v_inc_cash - v_exp_cash + v_tr_cash_delta)::numeric(12,2),
    (v_opening_bank + v_pay_bank + v_inc_bank - v_exp_bank + v_tr_bank_delta)::numeric(12,2);
end;
$$;

-- 5. Keep void_payment from churning allocations of closed-month payments.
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
  v_paid_on date;
  v_status text;
  v_entry_kind text;
  v_replayed_allocated numeric(12,2);
begin
  if not public.is_admin() then
    raise exception 'Only an active admin can void payments.' using errcode = '42501';
  end if;

  if btrim(coalesce(p_reason, '')) = '' then
    raise exception 'A reason is required to void a payment.' using errcode = '22023';
  end if;

  select flat_id, paid_on into v_flat_id, v_paid_on
  from public.payments
  where id = p_payment_id;

  if not found then
    raise exception 'Payment not found.' using errcode = 'P0002';
  end if;

  if public.is_month_closed(v_paid_on) then
    raise exception 'Month % is closed. Record a linked reversal in an open month instead.',
      to_char(v_paid_on, 'YYYY-MM')
      using errcode = '22023';
  end if;

  perform 1 from public.flats where id = v_flat_id for update;

  select status, entry_kind into v_status, v_entry_kind
  from public.payments
  where id = p_payment_id
  for update;

  if v_entry_kind = 'reversal' then
    raise exception 'Reversal entries cannot be voided here.' using errcode = '22023';
  end if;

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

  -- Reverse active allocations only for open-month payments; closed-month allocations stay untouched.
  update public.payment_allocations pa
  set
    is_reversed = true,
    reversed_at = now()
  from public.payments p
  where pa.payment_id = p.id
    and p.flat_id = v_flat_id
    and not pa.is_reversed
    and not public.is_month_closed(p.paid_on);

  v_replayed_allocated := public._apply_flat_advance(v_flat_id);

  return jsonb_build_object(
    'payment_id', p_payment_id,
    'flat_id', v_flat_id,
    'status', 'void',
    'replayed_allocated', v_replayed_allocated
  );
end;
$$;

-- Skip reversal rows inside _apply_flat_advance.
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
      and p.entry_kind = 'entry'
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

-- 6. Internal live totals calculator (used by get_society_month_totals and close_month).
create or replace function public._compute_live_month_totals(p_month date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_month_start date;
  v_month_end date;
  v_effective_start date;
  v_settings_configured boolean := false;
  v_society_name text := 'Residential Society Maintenance';
  v_opening_date date;
  v_active_flats integer := 0;

  v_open_cash numeric(12,2) := 0.00;
  v_open_bank numeric(12,2) := 0.00;
  v_close_cash numeric(12,2) := 0.00;
  v_close_bank numeric(12,2) := 0.00;
  v_avail_cash numeric(12,2) := 0.00;
  v_avail_bank numeric(12,2) := 0.00;

  v_expected numeric(12,2) := 0.00;
  v_settled_for_month numeric(12,2) := 0.00;
  v_pending_for_month numeric(12,2) := 0.00;
  v_total_pending numeric(12,2) := 0.00;

  v_collected_cash numeric(12,2) := 0.00;
  v_collected_bank numeric(12,2) := 0.00;
  v_other_income_cash numeric(12,2) := 0.00;
  v_other_income_bank numeric(12,2) := 0.00;
  v_expenses_cash numeric(12,2) := 0.00;
  v_expenses_bank numeric(12,2) := 0.00;
begin
  v_month_start := date_trunc('month', p_month)::date;
  v_month_end := (v_month_start + interval '1 month - 1 day')::date;

  select name, opening_date
  into v_society_name, v_opening_date
  from public.society_settings
  where id = 1;

  if found and v_opening_date is not null then
    v_settings_configured := true;
    v_effective_start := greatest(v_month_start, v_opening_date);
  else
    v_society_name := 'Residential Society Maintenance';
    v_effective_start := null;
  end if;

  select count(*)::integer
  into v_active_flats
  from public.flats
  where is_active = true;

  select
    coalesce(sum(c.amount), 0.00)::numeric(12,2),
    coalesce(
      sum(
        coalesce(
          (
            select sum(pa.amount)
            from public.payment_allocations pa
            where pa.charge_id = c.id
              and not pa.is_reversed
          ),
          0.00
        )
      ),
      0.00
    )::numeric(12,2)
  into v_expected, v_settled_for_month
  from public.maintenance_charges c
  where c.period = v_month_start
    and c.type = 'monthly';

  v_pending_for_month := greatest(v_expected - v_settled_for_month, 0.00)::numeric(12,2);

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
  into v_total_pending
  from public.maintenance_charges c;

  if v_settings_configured then
    select cb.cash_balance, cb.bank_balance
    into v_open_cash, v_open_bank
    from public._compute_cash_bank(v_month_start, false) cb;

    select cb.cash_balance, cb.bank_balance
    into v_close_cash, v_close_bank
    from public._compute_cash_bank(v_month_end, true) cb;

    select cb.cash_balance, cb.bank_balance
    into v_avail_cash, v_avail_bank
    from public._compute_cash_bank(null, true) cb;

    select
      coalesce(sum(case when p.method = 'cash' then (case when p.entry_kind = 'reversal' then -p.amount else p.amount end) else 0.00 end), 0.00)::numeric(12,2),
      coalesce(sum(case when p.method <> 'cash' then (case when p.entry_kind = 'reversal' then -p.amount else p.amount end) else 0.00 end), 0.00)::numeric(12,2)
    into v_collected_cash, v_collected_bank
    from public.payments p
    where p.status = 'active'
      and p.paid_on >= v_effective_start
      and p.paid_on <= v_month_end;

    select
      coalesce(sum(case when oi.method = 'cash' then (case when oi.entry_kind = 'reversal' then -oi.amount else oi.amount end) else 0.00 end), 0.00)::numeric(12,2),
      coalesce(sum(case when oi.method <> 'cash' then (case when oi.entry_kind = 'reversal' then -oi.amount else oi.amount end) else 0.00 end), 0.00)::numeric(12,2)
    into v_other_income_cash, v_other_income_bank
    from public.other_income oi
    where oi.status = 'active'
      and oi.received_on >= v_effective_start
      and oi.received_on <= v_month_end;

    select
      coalesce(sum(case when e.method = 'cash' then (case when e.entry_kind = 'reversal' then -e.amount else e.amount end) else 0.00 end), 0.00)::numeric(12,2),
      coalesce(sum(case when e.method <> 'cash' then (case when e.entry_kind = 'reversal' then -e.amount else e.amount end) else 0.00 end), 0.00)::numeric(12,2)
    into v_expenses_cash, v_expenses_bank
    from public.expenses e
    where e.status = 'active'
      and e.expense_date >= v_effective_start
      and e.expense_date <= v_month_end;
  end if;

  return jsonb_build_object(
    'month', to_char(v_month_start, 'YYYY-MM'),
    'settings_configured', v_settings_configured,
    'society_name', v_society_name,
    'opening_date', v_opening_date,
    'active_flats', v_active_flats,
    'expected', v_expected,
    'pending_for_month', v_pending_for_month,
    'total_pending', v_total_pending,
    'collected_cash', v_collected_cash,
    'collected_bank', v_collected_bank,
    'collected', (v_collected_cash + v_collected_bank)::numeric(12,2),
    'other_income_cash', v_other_income_cash,
    'other_income_bank', v_other_income_bank,
    'other_income', (v_other_income_cash + v_other_income_bank)::numeric(12,2),
    'expenses_cash', v_expenses_cash,
    'expenses_bank', v_expenses_bank,
    'expenses', (v_expenses_cash + v_expenses_bank)::numeric(12,2),
    'opening_cash', v_open_cash,
    'opening_bank', v_open_bank,
    'opening_balance', (v_open_cash + v_open_bank)::numeric(12,2),
    'closing_cash', v_close_cash,
    'closing_bank', v_close_bank,
    'closing_balance', (v_close_cash + v_close_bank)::numeric(12,2),
    'available_cash', v_avail_cash,
    'available_bank', v_avail_bank,
    'available_balance', (v_avail_cash + v_avail_bank)::numeric(12,2)
  );
end;
$$;

revoke all on function public._compute_live_month_totals(date) from public, anon, authenticated;

-- Update get_society_month_totals: closed months return their frozen snapshot totals
-- so later advances or reversals never alter closed months.
create or replace function public.get_society_month_totals(p_month date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_month_start date;
  v_snapshot jsonb;
  v_avail_cash numeric(12,2) := 0.00;
  v_avail_bank numeric(12,2) := 0.00;
begin
  if not public.is_active_user() then
    raise exception 'Active login required.' using errcode = '42501';
  end if;

  if p_month is null then
    raise exception 'Month is required.' using errcode = '22023';
  end if;

  v_month_start := date_trunc('month', p_month)::date;

  select mc.snapshot->'totals'
  into v_snapshot
  from public.month_closings mc
  where mc.month = v_month_start;

  if found and v_snapshot is not null then
    -- Keep historical month figures completely frozen; refresh only current live available balance.
    select cb.cash_balance, cb.bank_balance
    into v_avail_cash, v_avail_bank
    from public._compute_cash_bank(null, true) cb;

    return v_snapshot || jsonb_build_object(
      'is_closed', true,
      'available_cash', v_avail_cash,
      'available_bank', v_avail_bank,
      'available_balance', (v_avail_cash + v_avail_bank)::numeric(12,2)
    );
  end if;

  return public._compute_live_month_totals(v_month_start) || jsonb_build_object('is_closed', false);
end;
$$;

-- Helper: build detailed month snapshot for reports and month closing.
create or replace function public._build_live_month_snapshot(p_month date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_month_start date := date_trunc('month', p_month)::date;
  v_month_end date := (v_month_start + interval '1 month - 1 day')::date;
  v_opening_date date;
  v_effective_start date;
  v_today_ist date := (now() at time zone 'Asia/Kolkata')::date;
  v_totals jsonb;
  v_collections jsonb;
  v_pending_dues jsonb;
  v_expenses_by_category jsonb;
  v_other_income_rows jsonb;
begin
  select opening_date into v_opening_date
  from public.society_settings
  where id = 1;

  v_effective_start := case
    when v_opening_date is null then v_month_start
    else greatest(v_month_start, v_opening_date)
  end;

  v_totals := public._compute_live_month_totals(v_month_start);

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'receipt_no', p.receipt_no,
        'flat_number', f.flat_number,
        'paid_on', p.paid_on,
        'method', p.method,
        'entry_kind', p.entry_kind,
        'amount', case when p.entry_kind = 'reversal' then -p.amount else p.amount end,
        'reversal_reason', p.reversal_reason
      )
      order by p.paid_on asc, p.created_at asc
    ),
    '[]'::jsonb
  )
  into v_collections
  from public.payments p
  join public.flats f on f.id = p.flat_id
  where p.status = 'active'
    and p.paid_on >= v_effective_start
    and p.paid_on <= v_month_end;

  with unpaid_charges as (
    select
      f.id as flat_id,
      f.flat_number,
      c.due_date,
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
      )::numeric(12,2) as pending
    from public.flats f
    join public.maintenance_charges c on c.flat_id = f.id
    where f.is_active = true
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'flat_id', d.flat_id,
        'flat_number', d.flat_number,
        'pending', d.pending,
        'oldest_due_date', d.oldest_due_date,
        'age_days', greatest((v_today_ist - d.oldest_due_date), 0)
      )
      order by d.age_days desc, d.flat_number asc
    ),
    '[]'::jsonb
  )
  into v_pending_dues
  from (
    select
      flat_id,
      flat_number,
      sum(pending)::numeric(12,2) as pending,
      min(due_date) as oldest_due_date
    from unpaid_charges
    where pending > 0.00
    group by flat_id, flat_number
  ) d;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'category_id', ec_sum.category_id,
        'category_name', ec_sum.category_name,
        'cash', ec_sum.cash,
        'bank', ec_sum.bank,
        'total', (ec_sum.cash + ec_sum.bank)::numeric(12,2)
      )
      order by ec_sum.category_name asc
    ),
    '[]'::jsonb
  )
  into v_expenses_by_category
  from (
    select
      ec.id as category_id,
      ec.name as category_name,
      coalesce(sum(case when e.method = 'cash' then (case when e.entry_kind = 'reversal' then -e.amount else e.amount end) else 0.00 end), 0.00)::numeric(12,2) as cash,
      coalesce(sum(case when e.method <> 'cash' then (case when e.entry_kind = 'reversal' then -e.amount else e.amount end) else 0.00 end), 0.00)::numeric(12,2) as bank
    from public.expenses e
    join public.expense_categories ec on ec.id = e.category_id
    where e.status = 'active'
      and e.expense_date >= v_effective_start
      and e.expense_date <= v_month_end
    group by ec.id, ec.name
  ) ec_sum;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', oi.id,
        'title', oi.title,
        'received_on', oi.received_on,
        'method', oi.method,
        'reference_no', oi.reference_no,
        'entry_kind', oi.entry_kind,
        'amount', case when oi.entry_kind = 'reversal' then -oi.amount else oi.amount end,
        'reversal_reason', oi.reversal_reason
      )
      order by oi.received_on asc, oi.created_at asc
    ),
    '[]'::jsonb
  )
  into v_other_income_rows
  from public.other_income oi
  where oi.status = 'active'
    and oi.received_on >= v_effective_start
    and oi.received_on <= v_month_end;

  return jsonb_build_object(
    'month', to_char(v_month_start, 'YYYY-MM'),
    'totals', v_totals,
    'collections', v_collections,
    'pending_dues', v_pending_dues,
    'expenses_by_category', v_expenses_by_category,
    'other_income_rows', v_other_income_rows
  );
end;
$$;

revoke all on function public._build_live_month_snapshot(date) from public, anon, authenticated;

-- 7. close_month(month): sequential, ended month only, freezes snapshot permanently.
create or replace function public.close_month(p_month date)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_period date;
  v_current_month_ist date;
  v_opening_date date;
  v_last_closed date;
  v_expected_next date;
  v_snapshot jsonb;
begin
  if not public.is_admin() then
    raise exception 'Only an active admin can close a month.' using errcode = '42501';
  end if;

  if p_month is null then
    raise exception 'Month is required.' using errcode = '22023';
  end if;

  v_period := date_trunc('month', p_month)::date;
  v_current_month_ist := date_trunc('month', (now() at time zone 'Asia/Kolkata')::date)::date;

  if v_period >= v_current_month_ist then
    raise exception 'You can close a month only after it has ended.' using errcode = '22023';
  end if;

  if public.is_month_closed(v_period) then
    raise exception 'Month % is already closed.', to_char(v_period, 'YYYY-MM') using errcode = '23505';
  end if;

  select opening_date into v_opening_date
  from public.society_settings
  where id = 1;

  if not found or v_opening_date is null then
    raise exception 'Configure society settings before closing a month.' using errcode = '22023';
  end if;

  select max(month) into v_last_closed
  from public.month_closings;

  if v_last_closed is null then
    v_expected_next := date_trunc('month', v_opening_date)::date;
  else
    v_expected_next := (v_last_closed + interval '1 month')::date;
  end if;

  if v_period <> v_expected_next then
    raise exception 'Months must be closed in order. Next month to close is %.',
      to_char(v_expected_next, 'YYYY-MM')
      using errcode = '22023';
  end if;

  v_snapshot := public._build_live_month_snapshot(v_period);

  insert into public.month_closings (month, closed_by, snapshot)
  values (v_period, auth.uid(), v_snapshot);

  return jsonb_build_object(
    'month', to_char(v_period, 'YYYY-MM'),
    'closed_at', now(),
    'snapshot', v_snapshot
  );
end;
$$;

revoke all on function public.close_month(date) from public, anon;
grant execute on function public.close_month(date) to authenticated;

-- 8. reverse_closed_entry: record a linked reversal dated in an open month.
create or replace function public.reverse_closed_entry(
  p_table_name text,
  p_record_id uuid,
  p_reversal_date date,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_reason text := btrim(coalesce(p_reason, ''));
  v_new_id uuid;
  v_pay record;
  v_exp record;
  v_oi record;
  v_tr record;
begin
  if not public.is_admin() then
    raise exception 'Only an active admin can record reversals.' using errcode = '42501';
  end if;

  if v_reason = '' then
    raise exception 'A reason is required for a reversal.' using errcode = '22023';
  end if;

  if p_reversal_date is null then
    raise exception 'Reversal date is required.' using errcode = '22023';
  end if;

  if public.is_month_closed(p_reversal_date) then
    raise exception 'Reversal date must be in an open month.' using errcode = '22023';
  end if;

  if p_table_name = 'payments' then
    select * into v_pay from public.payments where id = p_record_id;
    if not found then raise exception 'Payment not found.' using errcode = 'P0002'; end if;
    if v_pay.status <> 'active' or v_pay.entry_kind <> 'entry' then
      raise exception 'Only active original payments can be reversed.' using errcode = '22023';
    end if;
    if not public.is_month_closed(v_pay.paid_on) then
      raise exception 'Use Void for payments in open months.' using errcode = '22023';
    end if;

    insert into public.payments (
      flat_id, amount, paid_on, method, reference_no, receipt_no,
      status, recorded_by, request_id, entry_kind, reversal_of_id, reversal_reason
    ) values (
      v_pay.flat_id,
      v_pay.amount,
      p_reversal_date,
      v_pay.method,
      v_pay.reference_no,
      'REV-' || lpad(nextval('public.receipt_number_seq')::text, 6, '0'),
      'active',
      auth.uid(),
      gen_random_uuid(),
      'reversal',
      v_pay.id,
      v_reason
    ) returning id into v_new_id;

  elsif p_table_name = 'expenses' then
    select * into v_exp from public.expenses where id = p_record_id;
    if not found then raise exception 'Expense not found.' using errcode = 'P0002'; end if;
    if v_exp.status <> 'active' or v_exp.entry_kind <> 'entry' then
      raise exception 'Only active original expenses can be reversed.' using errcode = '22023';
    end if;
    if not public.is_month_closed(v_exp.expense_date) then
      raise exception 'Use Void for expenses in open months.' using errcode = '22023';
    end if;

    insert into public.expenses (
      title, category_id, amount, expense_date, method, description,
      status, created_by, entry_kind, reversal_of_id, reversal_reason
    ) values (
      'Reversal: ' || v_exp.title,
      v_exp.category_id,
      v_exp.amount,
      p_reversal_date,
      v_exp.method,
      v_exp.description,
      'active',
      auth.uid(),
      'reversal',
      v_exp.id,
      v_reason
    ) returning id into v_new_id;

  elsif p_table_name = 'other_income' then
    select * into v_oi from public.other_income where id = p_record_id;
    if not found then raise exception 'Income record not found.' using errcode = 'P0002'; end if;
    if v_oi.status <> 'active' or v_oi.entry_kind <> 'entry' then
      raise exception 'Only active original income records can be reversed.' using errcode = '22023';
    end if;
    if not public.is_month_closed(v_oi.received_on) then
      raise exception 'Use Void for income records in open months.' using errcode = '22023';
    end if;

    insert into public.other_income (
      title, amount, received_on, method, reference_no,
      status, created_by, entry_kind, reversal_of_id, reversal_reason
    ) values (
      'Reversal: ' || v_oi.title,
      v_oi.amount,
      p_reversal_date,
      v_oi.method,
      v_oi.reference_no,
      'active',
      auth.uid(),
      'reversal',
      v_oi.id,
      v_reason
    ) returning id into v_new_id;

  elsif p_table_name = 'account_transfers' then
    select * into v_tr from public.account_transfers where id = p_record_id;
    if not found then raise exception 'Transfer not found.' using errcode = 'P0002'; end if;
    if v_tr.status <> 'active' or v_tr.entry_kind <> 'entry' then
      raise exception 'Only active original transfers can be reversed.' using errcode = '22023';
    end if;
    if not public.is_month_closed(v_tr.transfer_date) then
      raise exception 'Use Void for transfers in open months.' using errcode = '22023';
    end if;

    insert into public.account_transfers (
      transfer_date, amount, direction, note,
      status, created_by, entry_kind, reversal_of_id, reversal_reason
    ) values (
      p_reversal_date,
      v_tr.amount,
      v_tr.direction,
      'Reversal: ' || coalesce(v_tr.note, ''),
      'active',
      auth.uid(),
      'reversal',
      v_tr.id,
      v_reason
    ) returning id into v_new_id;

  else
    raise exception 'Unsupported table for reversal.' using errcode = '22023';
  end if;

  return jsonb_build_object(
    'reversal_id', v_new_id,
    'table_name', p_table_name,
    'reversal_of_id', p_record_id,
    'reversal_date', p_reversal_date
  );
end;
$$;

revoke all on function public.reverse_closed_entry(text, uuid, date, text) from public, anon;
grant execute on function public.reverse_closed_entry(text, uuid, date, text) to authenticated;

-- 9. Report RPCs: admin (all 5 reports) and member (summary + expenses by category only).
--    p_mode: 'month' (p_value 'YYYY-MM') or 'fy' (p_value 'YYYY' for Apr YYYY - Mar YYYY+1).
create or replace function public.get_report_data(
  p_mode text,
  p_value text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_start_month date;
  v_end_month date;
  v_month_iter date;
  v_snap jsonb;
  v_tot jsonb;

  v_is_closed boolean := false;
  v_label text;
  v_society_name text := 'Residential Society Maintenance';

  v_opening_cash numeric(12,2) := 0.00;
  v_opening_bank numeric(12,2) := 0.00;
  v_closing_cash numeric(12,2) := 0.00;
  v_closing_bank numeric(12,2) := 0.00;
  v_collected_cash numeric(12,2) := 0.00;
  v_collected_bank numeric(12,2) := 0.00;
  v_other_income_cash numeric(12,2) := 0.00;
  v_other_income_bank numeric(12,2) := 0.00;
  v_expenses_cash numeric(12,2) := 0.00;
  v_expenses_bank numeric(12,2) := 0.00;
  v_expected numeric(12,2) := 0.00;
  v_first boolean := true;

  v_collections jsonb := '[]'::jsonb;
  v_other_income_rows jsonb := '[]'::jsonb;
  v_pending_dues jsonb := '[]'::jsonb;
  v_cat_raw jsonb := '[]'::jsonb;
  v_cat_totals jsonb := '[]'::jsonb;
begin
  if not public.is_admin() then
    raise exception 'Only an active admin can view full reports.' using errcode = '42501';
  end if;

  if p_mode = 'month' then
    v_start_month := to_date(p_value || '-01', 'YYYY-MM-DD');
    v_end_month := v_start_month;
    v_label := p_value;
  elsif p_mode = 'fy' then
    v_start_month := make_date(p_value::integer, 4, 1);
    v_end_month := make_date(p_value::integer + 1, 3, 1);
    v_label := 'FY ' || p_value || '-' || right((p_value::integer + 1)::text, 2);
  else
    raise exception 'Invalid report mode.' using errcode = '22023';
  end if;

  v_month_iter := v_start_month;
  while v_month_iter <= v_end_month loop
    select mc.snapshot into v_snap
    from public.month_closings mc
    where mc.month = v_month_iter;

    if found and v_snap is not null then
      if p_mode = 'month' then
        v_is_closed := true;
      end if;
    else
      v_snap := public._build_live_month_snapshot(v_month_iter);
    end if;

    v_tot := v_snap->'totals';
    v_society_name := coalesce(v_tot->>'society_name', v_society_name);

    if v_first then
      v_opening_cash := coalesce((v_tot->>'opening_cash')::numeric(12,2), 0.00);
      v_opening_bank := coalesce((v_tot->>'opening_bank')::numeric(12,2), 0.00);
      v_first := false;
    end if;

    v_closing_cash := coalesce((v_tot->>'closing_cash')::numeric(12,2), 0.00);
    v_closing_bank := coalesce((v_tot->>'closing_bank')::numeric(12,2), 0.00);
    v_collected_cash := v_collected_cash + coalesce((v_tot->>'collected_cash')::numeric(12,2), 0.00);
    v_collected_bank := v_collected_bank + coalesce((v_tot->>'collected_bank')::numeric(12,2), 0.00);
    v_other_income_cash := v_other_income_cash + coalesce((v_tot->>'other_income_cash')::numeric(12,2), 0.00);
    v_other_income_bank := v_other_income_bank + coalesce((v_tot->>'other_income_bank')::numeric(12,2), 0.00);
    v_expenses_cash := v_expenses_cash + coalesce((v_tot->>'expenses_cash')::numeric(12,2), 0.00);
    v_expenses_bank := v_expenses_bank + coalesce((v_tot->>'expenses_bank')::numeric(12,2), 0.00);
    v_expected := v_expected + coalesce((v_tot->>'expected')::numeric(12,2), 0.00);

    v_collections := v_collections || coalesce(v_snap->'collections', '[]'::jsonb);
    v_other_income_rows := v_other_income_rows || coalesce(v_snap->'other_income_rows', '[]'::jsonb);
    v_pending_dues := coalesce(v_snap->'pending_dues', '[]'::jsonb);
    v_cat_raw := v_cat_raw || coalesce(v_snap->'expenses_by_category', '[]'::jsonb);

    v_month_iter := (v_month_iter + interval '1 month')::date;
  end loop;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'category_id', agg.category_id,
        'category_name', agg.category_name,
        'cash', agg.cash,
        'bank', agg.bank,
        'total', (agg.cash + agg.bank)::numeric(12,2)
      )
      order by agg.category_name asc
    ),
    '[]'::jsonb
  )
  into v_cat_totals
  from (
    select
      item->>'category_id' as category_id,
      max(item->>'category_name') as category_name,
      coalesce(sum((item->>'cash')::numeric(12,2)), 0.00)::numeric(12,2) as cash,
      coalesce(sum((item->>'bank')::numeric(12,2)), 0.00)::numeric(12,2) as bank
    from jsonb_array_elements(v_cat_raw) item
    group by item->>'category_id'
  ) agg;

  return jsonb_build_object(
    'mode', p_mode,
    'value', p_value,
    'label', v_label,
    'is_closed', v_is_closed,
    'society_name', v_society_name,
    'summary', jsonb_build_object(
      'opening_cash', v_opening_cash,
      'opening_bank', v_opening_bank,
      'opening_balance', (v_opening_cash + v_opening_bank)::numeric(12,2),
      'expected', v_expected,
      'collected_cash', v_collected_cash,
      'collected_bank', v_collected_bank,
      'collected', (v_collected_cash + v_collected_bank)::numeric(12,2),
      'other_income_cash', v_other_income_cash,
      'other_income_bank', v_other_income_bank,
      'other_income', (v_other_income_cash + v_other_income_bank)::numeric(12,2),
      'expenses_cash', v_expenses_cash,
      'expenses_bank', v_expenses_bank,
      'expenses', (v_expenses_cash + v_expenses_bank)::numeric(12,2),
      'closing_cash', v_closing_cash,
      'closing_bank', v_closing_bank,
      'closing_balance', (v_closing_cash + v_closing_bank)::numeric(12,2)
    ),
    'collections', v_collections,
    'pending_dues', v_pending_dues,
    'expenses_by_category', v_cat_totals,
    'other_income_rows', v_other_income_rows
  );
end;
$$;

revoke all on function public.get_report_data(text, text) from public, anon;
grant execute on function public.get_report_data(text, text) to authenticated;

create or replace function public.get_member_report_data(
  p_mode text,
  p_value text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_start_month date;
  v_end_month date;
  v_month_iter date;
  v_snap jsonb;
  v_tot jsonb;
  v_label text;
  v_society_name text := 'Residential Society Maintenance';

  v_opening_cash numeric(12,2) := 0.00;
  v_opening_bank numeric(12,2) := 0.00;
  v_closing_cash numeric(12,2) := 0.00;
  v_closing_bank numeric(12,2) := 0.00;
  v_income_cash numeric(12,2) := 0.00;
  v_income_bank numeric(12,2) := 0.00;
  v_expenses_cash numeric(12,2) := 0.00;
  v_expenses_bank numeric(12,2) := 0.00;
  v_first boolean := true;
  v_cat_raw jsonb := '[]'::jsonb;
  v_cat_totals jsonb := '[]'::jsonb;
begin
  if not public.is_active_user() then
    raise exception 'Active login required.' using errcode = '42501';
  end if;

  if p_mode = 'month' then
    v_start_month := to_date(p_value || '-01', 'YYYY-MM-DD');
    v_end_month := v_start_month;
    v_label := p_value;
  elsif p_mode = 'fy' then
    v_start_month := make_date(p_value::integer, 4, 1);
    v_end_month := make_date(p_value::integer + 1, 3, 1);
    v_label := 'FY ' || p_value || '-' || right((p_value::integer + 1)::text, 2);
  else
    raise exception 'Invalid report mode.' using errcode = '22023';
  end if;

  v_month_iter := v_start_month;
  while v_month_iter <= v_end_month loop
    select mc.snapshot into v_snap
    from public.month_closings mc
    where mc.month = v_month_iter;

    if not found or v_snap is null then
      v_snap := public._build_live_month_snapshot(v_month_iter);
    end if;

    v_tot := v_snap->'totals';
    v_society_name := coalesce(v_tot->>'society_name', v_society_name);

    if v_first then
      v_opening_cash := coalesce((v_tot->>'opening_cash')::numeric(12,2), 0.00);
      v_opening_bank := coalesce((v_tot->>'opening_bank')::numeric(12,2), 0.00);
      v_first := false;
    end if;

    v_closing_cash := coalesce((v_tot->>'closing_cash')::numeric(12,2), 0.00);
    v_closing_bank := coalesce((v_tot->>'closing_bank')::numeric(12,2), 0.00);
    v_income_cash := v_income_cash
      + coalesce((v_tot->>'collected_cash')::numeric(12,2), 0.00)
      + coalesce((v_tot->>'other_income_cash')::numeric(12,2), 0.00);
    v_income_bank := v_income_bank
      + coalesce((v_tot->>'collected_bank')::numeric(12,2), 0.00)
      + coalesce((v_tot->>'other_income_bank')::numeric(12,2), 0.00);
    v_expenses_cash := v_expenses_cash + coalesce((v_tot->>'expenses_cash')::numeric(12,2), 0.00);
    v_expenses_bank := v_expenses_bank + coalesce((v_tot->>'expenses_bank')::numeric(12,2), 0.00);
    v_cat_raw := v_cat_raw || coalesce(v_snap->'expenses_by_category', '[]'::jsonb);

    v_month_iter := (v_month_iter + interval '1 month')::date;
  end loop;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'category_id', agg.category_id,
        'category_name', agg.category_name,
        'cash', agg.cash,
        'bank', agg.bank,
        'total', (agg.cash + agg.bank)::numeric(12,2)
      )
      order by agg.category_name asc
    ),
    '[]'::jsonb
  )
  into v_cat_totals
  from (
    select
      item->>'category_id' as category_id,
      max(item->>'category_name') as category_name,
      coalesce(sum((item->>'cash')::numeric(12,2)), 0.00)::numeric(12,2) as cash,
      coalesce(sum((item->>'bank')::numeric(12,2)), 0.00)::numeric(12,2) as bank
    from jsonb_array_elements(v_cat_raw) item
    group by item->>'category_id'
  ) agg;

  return jsonb_build_object(
    'mode', p_mode,
    'value', p_value,
    'label', v_label,
    'society_name', v_society_name,
    'summary', jsonb_build_object(
      'opening_cash', v_opening_cash,
      'opening_bank', v_opening_bank,
      'opening_balance', (v_opening_cash + v_opening_bank)::numeric(12,2),
      'income_cash', v_income_cash,
      'income_bank', v_income_bank,
      'income', (v_income_cash + v_income_bank)::numeric(12,2),
      'expenses_cash', v_expenses_cash,
      'expenses_bank', v_expenses_bank,
      'expenses', (v_expenses_cash + v_expenses_bank)::numeric(12,2),
      'closing_cash', v_closing_cash,
      'closing_bank', v_closing_bank,
      'closing_balance', (v_closing_cash + v_closing_bank)::numeric(12,2)
    ),
    'expenses_by_category', v_cat_totals
  );
end;
$$;

revoke all on function public.get_member_report_data(text, text) from public, anon;
grant execute on function public.get_member_report_data(text, text) to authenticated;
