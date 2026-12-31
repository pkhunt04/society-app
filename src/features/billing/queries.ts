import "server-only";
import { moneyToPaise, paiseToMoneyString } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import type { PaymentMethod } from "./validation";

export type SocietySettingsData = {
  name: string;
  dueDay: string;
  openingCash: string;
  openingBank: string;
  openingDate: string;
  notificationsEnabled: boolean;
};

export type MonthSummaryRow = {
  flatId: string;
  flatNumber: string;
  due: string;
  paid: string;
  pending: string;
  advance: string;
  status: "paid" | "partially_paid" | "unpaid" | "no_charge";
};

export type PaymentHistoryItem = {
  id: string;
  flatId: string;
  flatNumber: string;
  receiptNo: string;
  amount: string;
  paidOn: string;
  method: PaymentMethod;
  referenceNo: string | null;
  status: "active" | "void";
  voidReason: string | null;
};

export type ReceiptData = {
  id: string;
  societyName: string;
  flatNumber: string;
  receiptNo: string;
  amount: string;
  paidOn: string;
  method: PaymentMethod;
  referenceNo: string | null;
  status: "active" | "void";
  voidReason: string | null;
  allocations: Array<{
    period: string;
    type: "monthly" | "arrears";
    dueDate: string;
    amount: string;
    isReversed: boolean;
  }>;
  allocatedActiveTotal: string;
  advanceRemaining: string;
};

export async function getSocietySettings(): Promise<SocietySettingsData | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("society_settings")
    .select("name, due_day, opening_cash, opening_bank, opening_date, notifications_enabled")
    .eq("id", 1)
    .maybeSingle();

  if (!data) return null;

  return {
    name: data.name,
    dueDay: String(data.due_day),
    openingCash: String(data.opening_cash),
    openingBank: String(data.opening_bank),
    openingDate: String(data.opening_date),
    notificationsEnabled: Boolean(data.notifications_enabled),
  };
}

export async function getAdminMonthSummary(
  monthIso: string,
): Promise<MonthSummaryRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_admin_month_summary", {
    p_month: monthIso,
  });

  if (error || !data) return [];

  return (
    data as Array<{
      flat_id: string;
      flat_number: string;
      due: string | number;
      paid: string | number;
      pending: string | number;
      advance: string | number;
      status: "paid" | "partially_paid" | "unpaid" | "no_charge";
    }>
  ).map((row) => ({
    flatId: row.flat_id,
    flatNumber: row.flat_number,
    due: String(row.due),
    paid: String(row.paid),
    pending: String(row.pending),
    advance: String(row.advance),
    status: row.status,
  }));
}

export async function getActiveFlatsOptions(): Promise<
  Array<{ id: string; flatNumber: string; monthlyAmount: string }>
> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("flats")
    .select("id, flat_number, monthly_amount")
    .eq("is_active", true)
    .order("flat_number", { ascending: true });

  return (data ?? []).map((f) => ({
    id: f.id,
    flatNumber: f.flat_number,
    monthlyAmount: String(f.monthly_amount),
  }));
}

export async function getPaymentHistory(): Promise<PaymentHistoryItem[]> {
  const supabase = await createClient();
  const [{ data: payments }, { data: flats }] = await Promise.all([
    supabase
      .from("payments")
      .select("id, flat_id, receipt_no, amount, paid_on, method, reference_no, status, void_reason")
      .order("paid_on", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase.from("flats").select("id, flat_number"),
  ]);

  const flatById = new Map<string, string>();
  for (const f of flats ?? []) {
    flatById.set(f.id, f.flat_number);
  }

  return (payments ?? []).map((p) => ({
    id: p.id,
    flatId: p.flat_id,
    flatNumber: flatById.get(p.flat_id) ?? "Unknown",
    receiptNo: p.receipt_no,
    amount: String(p.amount),
    paidOn: String(p.paid_on),
    method: p.method as PaymentMethod,
    referenceNo: p.reference_no,
    status: p.status === "void" ? "void" : "active",
    voidReason: p.void_reason,
  }));
}

export async function getReceiptById(paymentId: string): Promise<ReceiptData | null> {
  const supabase = await createClient();

  const { data: payment } = await supabase
    .from("payments")
    .select("id, flat_id, receipt_no, amount, paid_on, method, reference_no, status, void_reason")
    .eq("id", paymentId)
    .maybeSingle();

  if (!payment) return null;

  const [{ data: flat }, { data: settings }, { data: allocs }] = await Promise.all([
    supabase.from("flats").select("flat_number").eq("id", payment.flat_id).maybeSingle(),
    supabase.from("society_settings").select("name").eq("id", 1).maybeSingle(),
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
    societyName: settings?.name ?? "Residential Society Maintenance",
    flatNumber: flat?.flat_number ?? "Unknown",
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
