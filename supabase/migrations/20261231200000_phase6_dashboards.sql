-- Phase 6: Account transfers and unified calculation functions for dashboards & member views.
-- All money math uses numeric(12,2). Never hard delete financial records.

-- 1. account_transfers (admin only; transfers never change total balance)
create table public.account_transfers (
  id uuid primary key default gen_random_uuid(),
  transfer_date date not null,
  amount numeric(12,2) not null check (amount > 0),
  direction text not null check (direction in ('cash_to_bank', 'bank_to_cash')),
  note text,
  status text not null default 'active' check (status in ('active', 'void')),
  void_reason text,
  voided_at timestamptz,
  voided_by uuid,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'void' or btrim(coalesce(void_reason, '')) <> '')
);

create index account_transfers_date_idx
  on public.account_transfers (transfer_date desc);

create index account_transfers_status_idx
  on public.account_transfers (status);

-- Triggers: updated_at, no hard deletes, audit_log
create trigger account_transfers_set_updated_at
  before update on public.account_transfers
  for each row execute function public.set_updated_at();

create trigger account_transfers_prevent_hard_delete
  before delete on public.account_transfers
  for each row execute function public.prevent_hard_delete();

create trigger account_transfers_audit
  after insert or update or delete on public.account_transfers
  for each row execute function public.write_audit_log();

-- Privileges & RLS: admin only, no DELETE for anyone.
revoke all on public.account_transfers from public, anon, authenticated;
grant select, insert, update on public.account_transfers to authenticated;

alter table public.account_transfers enable row level security;

create policy account_transfers_select_admin
  on public.account_transfers
  for select
  to authenticated
  using (public.is_admin());

create policy account_transfers_insert_admin
  on public.account_transfers
  for insert
  to authenticated
  with check (public.is_admin());

create policy account_transfers_update_admin
  on public.account_transfers
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Internal helper: compute cash and bank balances from opening_date up to p_cutoff_date.
-- If p_cutoff_date is null, includes all active entries on or after opening_date.
-- If p_inclusive is false, includes entries strictly before p_cutoff_date (< p_cutoff_date).
-- Method 'cash' goes to cash; 'upi', 'bank_transfer', 'cheque' go to bank.
-- Entries dated before opening_date are never counted again.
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
  v_tr_cash_to_bank numeric(12,2) := 0.00;
  v_tr_bank_to_cash numeric(12,2) := 0.00;
begin
  select opening_cash, opening_bank, opening_date
  into v_opening_cash, v_opening_bank, v_opening_date
  from public.society_settings
  where id = 1;

  if not found or v_opening_date is null then
    return query select 0.00::numeric(12,2), 0.00::numeric(12,2);
    return;
  end if;

  -- Active maintenance payments received >= opening_date
  select
    coalesce(sum(case when p.method = 'cash' then p.amount else 0.00 end), 0.00)::numeric(12,2),
    coalesce(sum(case when p.method <> 'cash' then p.amount else 0.00 end), 0.00)::numeric(12,2)
  into v_pay_cash, v_pay_bank
  from public.payments p
  where p.status = 'active'
    and p.paid_on >= v_opening_date
    and (
      p_cutoff_date is null
      or (p_inclusive and p.paid_on <= p_cutoff_date)
      or (not p_inclusive and p.paid_on < p_cutoff_date)
    );

  -- Active other income >= opening_date
  select
    coalesce(sum(case when oi.method = 'cash' then oi.amount else 0.00 end), 0.00)::numeric(12,2),
    coalesce(sum(case when oi.method <> 'cash' then oi.amount else 0.00 end), 0.00)::numeric(12,2)
  into v_inc_cash, v_inc_bank
  from public.other_income oi
  where oi.status = 'active'
    and oi.received_on >= v_opening_date
    and (
      p_cutoff_date is null
      or (p_inclusive and oi.received_on <= p_cutoff_date)
      or (not p_inclusive and oi.received_on < p_cutoff_date)
    );

  -- Active expenses >= opening_date
  select
    coalesce(sum(case when e.method = 'cash' then e.amount else 0.00 end), 0.00)::numeric(12,2),
    coalesce(sum(case when e.method <> 'cash' then e.amount else 0.00 end), 0.00)::numeric(12,2)
  into v_exp_cash, v_exp_bank
  from public.expenses e
  where e.status = 'active'
    and e.expense_date >= v_opening_date
    and (
      p_cutoff_date is null
      or (p_inclusive and e.expense_date <= p_cutoff_date)
      or (not p_inclusive and e.expense_date < p_cutoff_date)
    );

  -- Active transfers >= opening_date (never change total balance)
  select
    coalesce(sum(case when t.direction = 'cash_to_bank' then t.amount else 0.00 end), 0.00)::numeric(12,2),
    coalesce(sum(case when t.direction = 'bank_to_cash' then t.amount else 0.00 end), 0.00)::numeric(12,2)
  into v_tr_cash_to_bank, v_tr_bank_to_cash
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
    (v_opening_cash + v_pay_cash + v_inc_cash - v_exp_cash - v_tr_cash_to_bank + v_tr_bank_to_cash)::numeric(12,2),
    (v_opening_bank + v_pay_bank + v_inc_bank - v_exp_bank + v_tr_cash_to_bank - v_tr_bank_to_cash)::numeric(12,2);
end;
$$;

revoke all on function public._compute_cash_bank(date, boolean) from public, anon, authenticated;

-- 2. Single source of truth for all society totals for a given month.
--    Callable by active users (members receive totals only, never other flats' records).
create or replace function public.get_society_month_totals(p_month date)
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
  if not public.is_active_user() then
    raise exception 'Active login required.' using errcode = '42501';
  end if;

  if p_month is null then
    raise exception 'Month is required.' using errcode = '22023';
  end if;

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

  -- Expected and pending for the selected month (monthly charges only; arrears excluded)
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

  -- Total pending across all charges, including arrears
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
    -- Month opening balance (strictly before month start)
    select cb.cash_balance, cb.bank_balance
    into v_open_cash, v_open_bank
    from public._compute_cash_bank(v_month_start, false) cb;

    -- Month closing balance (through month end)
    select cb.cash_balance, cb.bank_balance
    into v_close_cash, v_close_bank
    from public._compute_cash_bank(v_month_end, true) cb;

    -- Current available balance (all active entries >= opening_date)
    select cb.cash_balance, cb.bank_balance
    into v_avail_cash, v_avail_bank
    from public._compute_cash_bank(null, true) cb;

    -- Collected in month by payment date (from opening_date onward)
    select
      coalesce(sum(case when p.method = 'cash' then p.amount else 0.00 end), 0.00)::numeric(12,2),
      coalesce(sum(case when p.method <> 'cash' then p.amount else 0.00 end), 0.00)::numeric(12,2)
    into v_collected_cash, v_collected_bank
    from public.payments p
    where p.status = 'active'
      and p.paid_on >= v_effective_start
      and p.paid_on <= v_month_end;

    -- Other income in month (from opening_date onward)
    select
      coalesce(sum(case when oi.method = 'cash' then oi.amount else 0.00 end), 0.00)::numeric(12,2),
      coalesce(sum(case when oi.method <> 'cash' then oi.amount else 0.00 end), 0.00)::numeric(12,2)
    into v_other_income_cash, v_other_income_bank
    from public.other_income oi
    where oi.status = 'active'
      and oi.received_on >= v_effective_start
      and oi.received_on <= v_month_end;

    -- Expenses in month (from opening_date onward)
    select
      coalesce(sum(case when e.method = 'cash' then e.amount else 0.00 end), 0.00)::numeric(12,2),
      coalesce(sum(case when e.method <> 'cash' then e.amount else 0.00 end), 0.00)::numeric(12,2)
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

revoke all on function public.get_society_month_totals(date) from public, anon;
grant execute on function public.get_society_month_totals(date) to authenticated;

-- 3. Admin dashboard details (calls get_society_month_totals + flat/activity lists).
create or replace function public.get_admin_dashboard_details(p_month date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_totals jsonb;
  v_pending_flats jsonb;
  v_recent_payments jsonb;
  v_recent_expenses jsonb;
begin
  if not public.is_admin() then
    raise exception 'Only an active admin can view dashboard details.' using errcode = '42501';
  end if;

  v_totals := public.get_society_month_totals(p_month);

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
    having coalesce(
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
    ) > 0.00
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'flat_id', fp.flat_id,
        'flat_number', fp.flat_number,
        'pending', fp.pending
      )
      order by fp.pending desc, fp.flat_number asc
    ),
    '[]'::jsonb
  )
  into v_pending_flats
  from flat_pending fp;

  select coalesce(
    jsonb_agg(row_to_json(rp) order by rp.paid_on desc, rp.created_at desc),
    '[]'::jsonb
  )
  into v_recent_payments
  from (
    select
      p.id,
      p.receipt_no,
      f.flat_number,
      p.amount,
      p.paid_on,
      p.method,
      p.status,
      p.created_at
    from public.payments p
    join public.flats f on f.id = p.flat_id
    where p.status = 'active'
    order by p.paid_on desc, p.created_at desc
    limit 5
  ) rp;

  select coalesce(
    jsonb_agg(row_to_json(re) order by re.expense_date desc, re.created_at desc),
    '[]'::jsonb
  )
  into v_recent_expenses
  from (
    select
      e.id,
      e.title,
      ec.name as category_name,
      e.amount,
      e.expense_date,
      e.method,
      e.created_at
    from public.expenses e
    join public.expense_categories ec on ec.id = e.category_id
    where e.status = 'active'
    order by e.expense_date desc, e.created_at desc
    limit 5
  ) re;

  return jsonb_build_object(
    'totals', v_totals,
    'pending_flats', v_pending_flats,
    'recent_payments', v_recent_payments,
    'recent_expenses', v_recent_expenses
  );
end;
$$;

revoke all on function public.get_admin_dashboard_details(date) from public, anon;
grant execute on function public.get_admin_dashboard_details(date) to authenticated;

-- 4. Member home summary (uses get_society_month_totals + only the caller's own flat).
create or replace function public.get_member_home_summary(p_month date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_month_start date;
  v_totals jsonb;
  v_flat_id uuid;
  v_flat_number text;
  v_from_date date;
  v_from_month date;
  v_my_due numeric(12,2) := 0.00;
  v_my_advance numeric(12,2) := 0.00;
  v_month_due numeric(12,2) := 0.00;
  v_month_paid numeric(12,2) := 0.00;
  v_my_status text := 'no_charge';
begin
  if not public.is_active_user() then
    raise exception 'Active login required.' using errcode = '42501';
  end if;

  v_month_start := date_trunc('month', p_month)::date;
  v_totals := public.get_society_month_totals(v_month_start);

  select fr.flat_id, f.flat_number, fr.from_date
  into v_flat_id, v_flat_number, v_from_date
  from public.flat_residents fr
  join public.flats f on f.id = fr.flat_id
  where fr.profile_id = auth.uid()
    and fr.to_date is null
    and f.is_active = true
  limit 1;

  if found then
    v_from_month := date_trunc('month', v_from_date)::date;

    -- Member's total pending due on their flat from move-in month onward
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
    into v_my_due
    from public.maintenance_charges c
    where c.flat_id = v_flat_id
      and c.period >= v_from_month;

    -- Member's available advance on active payments from move-in date onward
    select coalesce(
      sum(
        greatest(
          p.amount - coalesce(
            (
              select sum(pa.amount)
              from public.payment_allocations pa
              where pa.payment_id = p.id
                and not pa.is_reversed
            ),
            0.00
          ),
          0.00
        )
      ),
      0.00
    )::numeric(12,2)
    into v_my_advance
    from public.payments p
    where p.flat_id = v_flat_id
      and p.status = 'active'
      and p.paid_on >= v_from_date;

    -- Selected month status for this flat (if within residency)
    if v_month_start >= v_from_month then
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
      into v_month_due, v_month_paid
      from public.maintenance_charges c
      where c.flat_id = v_flat_id
        and c.period = v_month_start
        and c.type = 'monthly';
    end if;

    if v_month_due > 0.00 then
      if v_month_paid >= v_month_due then
        v_my_status := 'paid';
      elsif v_month_paid > 0.00 then
        v_my_status := 'partially_paid';
      else
        v_my_status := 'unpaid';
      end if;
    elsif v_my_due > 0.00 then
      v_my_status := 'unpaid';
    else
      v_my_status := 'no_charge';
    end if;
  end if;

  return jsonb_build_object(
    'flat_number', v_flat_number,
    'my_due', v_my_due,
    'my_advance', v_my_advance,
    'my_status', v_my_status,
    'totals', v_totals
  );
end;
$$;

revoke all on function public.get_member_home_summary(date) from public, anon;
grant execute on function public.get_member_home_summary(date) to authenticated;
