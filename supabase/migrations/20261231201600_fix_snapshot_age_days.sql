-- Fix column d.age_days does not exist error in _build_live_month_snapshot().
-- Compute age_days inside subquery d so ORDER BY d.age_days resolves cleanly.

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
        'age_days', d.age_days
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
      min(due_date) as oldest_due_date,
      greatest((v_today_ist - min(due_date)), 0) as age_days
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
