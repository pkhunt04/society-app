import "server-only";
import { moneyToPaise, paiseToMoneyString } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import type { PaymentMethod } from "@/features/billing/validation";
import type { ReceiptData } from "@/features/billing/queries";
import { getMonthDateRange } from "@/features/expenses/validation";
import type { TransferDirection } from "./service";

export type SocietyMonthTotals = {
  month: string;
  settingsConfigured: boolean;
  societyName: string;
  openingDate: string | null;
  activeFlats: number;
  expected: string;
  pendingForMonth: string;
  totalPending: string;
  collectedCash: string;
  collectedBank: string;
  collected: string;
  otherIncomeCash: string;
  otherIncomeBank: string;
  otherIncome: string;
  expensesCash: string;
  expensesBank: string;
  expenses: string;
  openingCash: string;
  openingBank: string;
  openingBalance: string;
  closingCash: string;
  closingBank: string;
  closingBalance: string;
  availableCash: string;
  availableBank: string;
  availableBalance: string;
};

export type AdminDashboardData = {
  totals: SocietyMonthTotals;
  pendingFlats: Array<{
    flatId: string;
    flatNumber: string;
    pending: string;
  }>;
  recentPayments: Array<{
    id: string;
    receiptNo: string;
    flatNumber: string;
    amount: string;
    paidOn: string;
    method: PaymentMethod;
  }>;
  recentExpenses: Array<{
    id: string;
    title: string;
    categoryName: string;
    amount: string;
    expenseDate: string;
    method: PaymentMethod;
  }>;
};

export type MemberHomeSummaryData = {
  flatNumber: string | null;
  myDue: string;
  myAdvance: string;
  myStatus: "paid" | "partially_paid" | "unpaid" | "no_charge";
  totals: SocietyMonthTotals;
};

export type TransferItem = {
  id: string;
  transferDate: string;
  amount: string;
  direction: TransferDirection;
  note: string | null;
  status: "active" | "void";
  voidReason: string | null;
};

function mapTotals(raw: Record<string, unknown>): SocietyMonthTotals {
  return {
    month: String(raw.month ?? ""),
    settingsConfigured: Boolean(raw.settings_configured),
    societyName: String(raw.society_name ?? "Residential Society Maintenance"),
    openingDate: raw.opening_date ? String(raw.opening_date) : null,
    activeFlats: Number(raw.active_flats ?? 0),
    expected: String(raw.expected ?? "0.00"),
    pendingForMonth: String(raw.pending_for_month ?? "0.00"),
    totalPending: String(raw.total_pending ?? "0.00"),
    collectedCash: String(raw.collected_cash ?? "0.00"),
    collectedBank: String(raw.collected_bank ?? "0.00"),
    collected: String(raw.collected ?? "0.00"),
    otherIncomeCash: String(raw.other_income_cash ?? "0.00"),
    otherIncomeBank: String(raw.other_income_bank ?? "0.00"),
    otherIncome: String(raw.other_income ?? "0.00"),
    expensesCash: String(raw.expenses_cash ?? "0.00"),
    expensesBank: String(raw.expenses_bank ?? "0.00"),
    expenses: String(raw.expenses ?? "0.00"),
    openingCash: String(raw.opening_cash ?? "0.00"),
    openingBank: String(raw.opening_bank ?? "0.00"),
    openingBalance: String(raw.opening_balance ?? "0.00"),
    closingCash: String(raw.closing_cash ?? "0.00"),
    closingBank: String(raw.closing_bank ?? "0.00"),
    closingBalance: String(raw.closing_balance ?? "0.00"),
    availableCash: String(raw.available_cash ?? "0.00"),
    availableBank: String(raw.available_bank ?? "0.00"),
    availableBalance: String(raw.available_balance ?? "0.00"),
  };
}

export async function getAdminDashboardDetails(
  month: string,
): Promise<AdminDashboardData | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_admin_dashboard_details", {
    p_month: `${month}-01`,
  });

  if (error || !data) return null;

  const payload = data as {
    totals: Record<string, unknown>;
    pending_flats: Array<{
      flat_id: string;
      flat_number: string;
      pending: string | number;
    }>;
    recent_payments: Array<{
      id: string;
      receipt_no: string;
      flat_number: string;
      amount: string | number;
      paid_on: string;
      method: PaymentMethod;
    }>;
    recent_expenses: Array<{
      id: string;
      title: string;
      category_name: string;
      amount: string | number;
      expense_date: string;
      method: PaymentMethod;
    }>;
  };

  return {
    totals: mapTotals(payload.totals),
    pendingFlats: (payload.pending_flats ?? []).map((row) => ({
      flatId: row.flat_id,
      flatNumber: row.flat_number,
      pending: String(row.pending),
    })),
    recentPayments: (payload.recent_payments ?? []).map((row) => ({
      id: row.id,
      receiptNo: row.receipt_no,
      flatNumber: row.flat_number,
      amount: String(row.amount),
      paidOn: String(row.paid_on),
      method: row.method,
    })),
    recentExpenses: (payload.recent_expenses ?? []).map((row) => ({
      id: row.id,
      title: row.title,
      categoryName: row.category_name,
      amount: String(row.amount),
      expenseDate: String(row.expense_date),
      method: row.method,
    })),
  };
}

export async function getMemberHomeSummary(
  month: string,
): Promise<MemberHomeSummaryData | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_member_home_summary", {
    p_month: `${month}-01`,
  });

  if (error || !data) return null;

  const payload = data as {
    flat_number: string | null;
    my_due: string | number;
    my_advance: string | number;
    my_status: "paid" | "partially_paid" | "unpaid" | "no_charge";
    totals: Record<string, unknown>;
  };

  return {
    flatNumber: payload.flat_number,
    myDue: String(payload.my_due ?? "0.00"),
    myAdvance: String(payload.my_advance ?? "0.00"),
    myStatus: payload.my_status ?? "no_charge",
    totals: mapTotals(payload.totals),
  };
}

export async function getSocietyMonthTotals(
  month: string,
): Promise<SocietyMonthTotals | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_society_month_totals", {
    p_month: `${month}-01`,
  });

  if (error || !data) return null;
  return mapTotals(data as Record<string, unknown>);
}

export async function getAdminTransfers(month: string): Promise<TransferItem[]> {
  const supabase = await createClient();
  const { startDate, endDate } = getMonthDateRange(month);

  const { data } = await supabase
    .from("account_transfers")
    .select("id, transfer_date, amount, direction, note, status, void_reason")
    .gte("transfer_date", startDate)
    .lte("transfer_date", endDate)
    .order("transfer_date", { ascending: false })
    .order("created_at", { ascending: false });

  return (data ?? []).map((row) => ({
    id: row.id,
    transferDate: String(row.transfer_date),
    amount: String(row.amount),
    direction: row.direction === "bank_to_cash" ? "bank_to_cash" : "cash_to_bank",
    note: row.note,
    status: row.status === "void" ? "void" : "active",
    voidReason: row.void_reason,
  }));
}

export async function getMemberOwnPayments(): Promise<
  Array<{
    id: string;
    receiptNo: string;
    amount: string;
    paidOn: string;
    method: PaymentMethod;
    referenceNo: string | null;
    status: "active" | "void";
    voidReason: string | null;
  }>
> {
  const supabase = await createClient();
  // RLS enforces that members read only their own flat's payments from move-in date.
  const { data } = await supabase
    .from("payments")
    .select("id, receipt_no, amount, paid_on, method, reference_no, status, void_reason")
    .order("paid_on", { ascending: false })
    .order("created_at", { ascending: false });

  return (data ?? []).map((p) => ({
    id: p.id,
    receiptNo: p.receipt_no,
    amount: String(p.amount),
    paidOn: String(p.paid_on),
    method: p.method as PaymentMethod,
    referenceNo: p.reference_no,
    status: p.status === "void" ? "void" : "active",
    voidReason: p.void_reason,
  }));
}

export async function getMemberReceiptById(
  paymentId: string,
  monthForName: string,
): Promise<ReceiptData | null> {
  const supabase = await createClient();
  // RLS blocks reading any payment belonging to another flat.
  const { data: payment } = await supabase
    .from("payments")
    .select("id, flat_id, receipt_no, amount, paid_on, method, reference_no, status, void_reason")
    .eq("id", paymentId)
    .maybeSingle();

  if (!payment) return null;

  const [{ data: flat }, totals, { data: allocs }] = await Promise.all([
    supabase.from("flats").select("flat_number").eq("id", payment.flat_id).maybeSingle(),
    getSocietyMonthTotals(monthForName),
    supabase
      .from("payment_allocations")
      .select("amount, is_reversed, charge_id")
      .eq("payment_id", payment.id)
      .order("created_at", { ascending: true }),
  ]);

  const chargeIds = Array.from(new Set((allocs ?? []).map((a) => a.charge_id)));
  const chargeById = new Map<
    string,
    { period: string; type: "monthly" | "arrears"; due_date: string }
  >();

  if (chargeIds.length > 0) {
    const { data: charges } = await supabase
      .from("maintenance_charges")
      .select("id, period, type, due_date")
      .in("id", chargeIds);
    for (const c of charges ?? []) {
      chargeById.set(c.id, {
        period: String(c.period),
        type: c.type === "arrears" ? "arrears" : "monthly",
        due_date: String(c.due_date),
      });
    }
  }

  const allocations = (allocs ?? []).map((a) => {
    const charge = chargeById.get(a.charge_id);
    return {
      period: charge?.period ?? "",
      type: charge?.type ?? ("monthly" as const),
      dueDate: charge?.due_date ?? "",
      amount: String(a.amount),
      isReversed: Boolean(a.is_reversed),
    };
  });

  const activeAllocPaise = allocations
    .filter((a) => !a.isReversed)
    .reduce((acc, a) => acc + moneyToPaise(a.amount), BigInt(0));

  const paymentPaise = moneyToPaise(String(payment.amount));
  const advancePaise =
    payment.status === "active" && paymentPaise > activeAllocPaise
      ? paymentPaise - activeAllocPaise
      : BigInt(0);

  return {
    id: payment.id,
    societyName: totals?.societyName ?? "Residential Society Maintenance",
    flatNumber: flat?.flat_number ?? "Your Flat",
    receiptNo: payment.receipt_no,
    amount: String(payment.amount),
    paidOn: String(payment.paid_on),
    method: payment.method as PaymentMethod,
    referenceNo: payment.reference_no,
    status: payment.status === "void" ? "void" : "active",
    voidReason: payment.void_reason,
    allocations,
    allocatedActiveTotal: paiseToMoneyString(activeAllocPaise),
    advanceRemaining: paiseToMoneyString(advancePaise),
  };
}
