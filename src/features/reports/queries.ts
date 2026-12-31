import "server-only";
import { createClient } from "@/lib/supabase/server";
import { nextMonthString, type ReportMode } from "./service";

export type CategoryExpenseRow = {
  categoryId: string;
  categoryName: string;
  cash: string;
  bank: string;
  total: string;
};

export type AdminReportData = {
  mode: ReportMode;
  value: string;
  label: string;
  isClosed: boolean;
  societyName: string;
  summary: {
    openingCash: string;
    openingBank: string;
    openingBalance: string;
    expected: string;
    collectedCash: string;
    collectedBank: string;
    collected: string;
    otherIncomeCash: string;
    otherIncomeBank: string;
    otherIncome: string;
    expensesCash: string;
    expensesBank: string;
    expenses: string;
    closingCash: string;
    closingBank: string;
    closingBalance: string;
  };
  collections: Array<{
    receiptNo: string;
    flatNumber: string;
    paidOn: string;
    method: string;
    entryKind: string;
    amount: string;
    reversalReason: string | null;
  }>;
  pendingDues: Array<{
    flatId: string;
    flatNumber: string;
    pending: string;
    oldestDueDate: string;
    ageDays: number;
  }>;
  expensesByCategory: CategoryExpenseRow[];
  otherIncomeRows: Array<{
    id: string;
    title: string;
    receivedOn: string;
    method: string;
    referenceNo: string | null;
    entryKind: string;
    amount: string;
    reversalReason: string | null;
  }>;
};

export type MemberReportData = {
  mode: ReportMode;
  value: string;
  label: string;
  societyName: string;
  summary: {
    openingCash: string;
    openingBank: string;
    openingBalance: string;
    incomeCash: string;
    incomeBank: string;
    income: string;
    expensesCash: string;
    expensesBank: string;
    expenses: string;
    closingCash: string;
    closingBank: string;
    closingBalance: string;
  };
  expensesByCategory: CategoryExpenseRow[];
};

export type ReversalCandidate = {
  tableName: "payments" | "expenses" | "other_income" | "account_transfers";
  id: string;
  label: string;
  date: string;
  amount: string;
};

export async function getAdminReportData(
  mode: ReportMode,
  value: string,
): Promise<AdminReportData | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_report_data", {
    p_mode: mode,
    p_value: value,
  });

  if (error || !data) return null;

  const raw = data as Record<string, unknown>;
  const s = (raw.summary ?? {}) as Record<string, unknown>;

  return {
    mode: raw.mode === "fy" ? "fy" : "month",
    value: String(raw.value ?? value),
    label: String(raw.label ?? value),
    isClosed: Boolean(raw.is_closed),
    societyName: String(raw.society_name ?? "Residential Society Maintenance"),
    summary: {
      openingCash: String(s.opening_cash ?? "0.00"),
      openingBank: String(s.opening_bank ?? "0.00"),
      openingBalance: String(s.opening_balance ?? "0.00"),
      expected: String(s.expected ?? "0.00"),
      collectedCash: String(s.collected_cash ?? "0.00"),
      collectedBank: String(s.collected_bank ?? "0.00"),
      collected: String(s.collected ?? "0.00"),
      otherIncomeCash: String(s.other_income_cash ?? "0.00"),
      otherIncomeBank: String(s.other_income_bank ?? "0.00"),
      otherIncome: String(s.other_income ?? "0.00"),
      expensesCash: String(s.expenses_cash ?? "0.00"),
      expensesBank: String(s.expenses_bank ?? "0.00"),
      expenses: String(s.expenses ?? "0.00"),
      closingCash: String(s.closing_cash ?? "0.00"),
      closingBank: String(s.closing_bank ?? "0.00"),
      closingBalance: String(s.closing_balance ?? "0.00"),
    },
    collections: ((raw.collections as Array<Record<string, unknown>>) ?? []).map((c) => ({
      receiptNo: String(c.receipt_no ?? ""),
      flatNumber: String(c.flat_number ?? ""),
      paidOn: String(c.paid_on ?? ""),
      method: String(c.method ?? ""),
      entryKind: String(c.entry_kind ?? "entry"),
      amount: String(c.amount ?? "0.00"),
      reversalReason: c.reversal_reason ? String(c.reversal_reason) : null,
    })),
    pendingDues: ((raw.pending_dues as Array<Record<string, unknown>>) ?? []).map((d) => ({
      flatId: String(d.flat_id ?? ""),
      flatNumber: String(d.flat_number ?? ""),
      pending: String(d.pending ?? "0.00"),
      oldestDueDate: String(d.oldest_due_date ?? ""),
      ageDays: Number(d.age_days ?? 0),
    })),
    expensesByCategory: ((raw.expenses_by_category as Array<Record<string, unknown>>) ?? []).map((e) => ({
      categoryId: String(e.category_id ?? ""),
      categoryName: String(e.category_name ?? ""),
      cash: String(e.cash ?? "0.00"),
      bank: String(e.bank ?? "0.00"),
      total: String(e.total ?? "0.00"),
    })),
    otherIncomeRows: ((raw.other_income_rows as Array<Record<string, unknown>>) ?? []).map((o) => ({
      id: String(o.id ?? ""),
      title: String(o.title ?? ""),
      receivedOn: String(o.received_on ?? ""),
      method: String(o.method ?? ""),
      referenceNo: o.reference_no ? String(o.reference_no) : null,
      entryKind: String(o.entry_kind ?? "entry"),
      amount: String(o.amount ?? "0.00"),
      reversalReason: o.reversal_reason ? String(o.reversal_reason) : null,
    })),
  };
}

export async function getMemberReportData(
  mode: ReportMode,
  value: string,
): Promise<MemberReportData | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_member_report_data", {
    p_mode: mode,
    p_value: value,
  });

  if (error || !data) return null;

  const raw = data as Record<string, unknown>;
  const s = (raw.summary ?? {}) as Record<string, unknown>;

  return {
    mode: raw.mode === "fy" ? "fy" : "month",
    value: String(raw.value ?? value),
    label: String(raw.label ?? value),
    societyName: String(raw.society_name ?? "Residential Society Maintenance"),
    summary: {
      openingCash: String(s.opening_cash ?? "0.00"),
      openingBank: String(s.opening_bank ?? "0.00"),
      openingBalance: String(s.opening_balance ?? "0.00"),
      incomeCash: String(s.income_cash ?? "0.00"),
      incomeBank: String(s.income_bank ?? "0.00"),
      income: String(s.income ?? "0.00"),
      expensesCash: String(s.expenses_cash ?? "0.00"),
      expensesBank: String(s.expenses_bank ?? "0.00"),
      expenses: String(s.expenses ?? "0.00"),
      closingCash: String(s.closing_cash ?? "0.00"),
      closingBank: String(s.closing_bank ?? "0.00"),
      closingBalance: String(s.closing_balance ?? "0.00"),
    },
    expensesByCategory: ((raw.expenses_by_category as Array<Record<string, unknown>>) ?? []).map((e) => ({
      categoryId: String(e.category_id ?? ""),
      categoryName: String(e.category_name ?? ""),
      cash: String(e.cash ?? "0.00"),
      bank: String(e.bank ?? "0.00"),
      total: String(e.total ?? "0.00"),
    })),
  };
}

export async function getClosingOverview(currentMonthIst: string) {
  const supabase = await createClient();

  const [{ data: settings }, { data: closedRows }] = await Promise.all([
    supabase
      .from("society_settings")
      .select("opening_date")
      .eq("id", 1)
      .maybeSingle(),
    supabase
      .from("month_closings")
      .select("month, closed_at, snapshot")
      .order("month", { ascending: false }),
  ]);

  const openingMonth = settings?.opening_date
    ? String(settings.opening_date).slice(0, 7)
    : null;

  const closedMonths = (closedRows ?? []).map((row) => {
    const snap = row.snapshot as {
      totals?: {
        closing_balance?: string | number;
        collected?: string | number;
        expenses?: string | number;
      };
    };
    return {
      month: String(row.month).slice(0, 7),
      closedAt: String(row.closed_at),
      collected: String(snap?.totals?.collected ?? "0.00"),
      expenses: String(snap?.totals?.expenses ?? "0.00"),
      closingBalance: String(snap?.totals?.closing_balance ?? "0.00"),
    };
  });

  const lastClosedMonth = closedMonths.length > 0 ? closedMonths[0].month : null;
  const candidateMonth = openingMonth
    ? lastClosedMonth
      ? nextMonthString(lastClosedMonth)
      : openingMonth
    : null;

  const nextClosableMonth =
    candidateMonth && candidateMonth < currentMonthIst ? candidateMonth : null;

  let reviewTotals: AdminReportData["summary"] | null = null;
  if (nextClosableMonth) {
    const report = await getAdminReportData("month", nextClosableMonth);
    reviewTotals = report?.summary ?? null;
  }

  // Load recent active original entries from closed months for linked reversals.
  const reversalCandidates: ReversalCandidate[] = [];
  if (closedMonths.length > 0) {
    const maxClosed = `${closedMonths[0].month}-31`;
    const [{ data: pays }, { data: exps }, { data: ois }, { data: trs }] =
      await Promise.all([
        supabase
          .from("payments")
          .select("id, receipt_no, paid_on, amount")
          .eq("status", "active")
          .eq("entry_kind", "entry")
          .lte("paid_on", maxClosed)
          .order("paid_on", { ascending: false })
          .limit(30),
        supabase
          .from("expenses")
          .select("id, title, expense_date, amount")
          .eq("status", "active")
          .eq("entry_kind", "entry")
          .lte("expense_date", maxClosed)
          .order("expense_date", { ascending: false })
          .limit(30),
        supabase
          .from("other_income")
          .select("id, title, received_on, amount")
          .eq("status", "active")
          .eq("entry_kind", "entry")
          .lte("received_on", maxClosed)
          .order("received_on", { ascending: false })
          .limit(30),
        supabase
          .from("account_transfers")
          .select("id, direction, transfer_date, amount")
          .eq("status", "active")
          .eq("entry_kind", "entry")
          .lte("transfer_date", maxClosed)
          .order("transfer_date", { ascending: false })
          .limit(30),
      ]);

    const closedSet = new Set(closedMonths.map((c) => c.month));
    for (const p of pays ?? []) {
      const d = String(p.paid_on);
      if (closedSet.has(d.slice(0, 7))) {
        reversalCandidates.push({
          tableName: "payments",
          id: p.id,
          label: `Payment ${p.receipt_no}`,
          date: d,
          amount: String(p.amount),
        });
      }
    }
    for (const e of exps ?? []) {
      const d = String(e.expense_date);
      if (closedSet.has(d.slice(0, 7))) {
        reversalCandidates.push({
          tableName: "expenses",
          id: e.id,
          label: `Expense: ${e.title}`,
          date: d,
          amount: String(e.amount),
        });
      }
    }
    for (const o of ois ?? []) {
      const d = String(o.received_on);
      if (closedSet.has(d.slice(0, 7))) {
        reversalCandidates.push({
          tableName: "other_income",
          id: o.id,
          label: `Other income: ${o.title}`,
          date: d,
          amount: String(o.amount),
        });
      }
    }
    for (const t of trs ?? []) {
      const d = String(t.transfer_date);
      if (closedSet.has(d.slice(0, 7))) {
        reversalCandidates.push({
          tableName: "account_transfers",
          id: t.id,
          label: `Transfer: ${t.direction === "cash_to_bank" ? "Cash → Bank" : "Bank → Cash"}`,
          date: d,
          amount: String(t.amount),
        });
      }
    }
  }

  return {
    openingMonth,
    lastClosedMonth,
    nextClosableMonth,
    reviewTotals,
    closedMonths,
    reversalCandidates,
  };
}
