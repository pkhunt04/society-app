"use server";

import { revalidatePath } from "next/cache";
import { getAuthContext } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { formatInr } from "@/lib/money";
import {
  normalizeMonthInput,
  validateArrearsInput,
  validatePaymentInput,
  validateSettingsInput,
  validateVoidInput,
} from "./validation";

export type BillingActionResult = {
  ok: boolean;
  error?: string;
  message?: string;
  paymentId?: string;
  receiptNo?: string;
};

async function verifyActiveAdmin(): Promise<{ ok: true } | { ok: false; error: string }> {
  const auth = await getAuthContext();
  if (!auth || auth.role !== "admin" || !auth.isActive || auth.mustChangePassword) {
    return { ok: false, error: "Only an active admin can perform this action." };
  }
  return { ok: true };
}

function revalidateBillingPaths() {
  revalidatePath("/admin", "layout");
  revalidatePath("/member", "layout");
  revalidatePath("/admin/settings");
  revalidatePath("/admin/charges");
  revalidatePath("/admin/payments");
  revalidatePath("/admin/announcements");
  revalidatePath("/admin/notifications");
  revalidatePath("/member/notifications");
}

export async function saveSocietySettingsAction(
  _prev: BillingActionResult,
  formData: FormData,
): Promise<BillingActionResult> {
  const adminCheck = await verifyActiveAdmin();
  if (!adminCheck.ok) return adminCheck;

  const validated = validateSettingsInput({
    name: String(formData.get("name") ?? ""),
    dueDay: String(formData.get("dueDay") ?? ""),
    openingCash: String(formData.get("openingCash") ?? ""),
    openingBank: String(formData.get("openingBank") ?? ""),
    openingDate: String(formData.get("openingDate") ?? ""),
  });

  if (!validated.ok) return { ok: false, error: validated.error };

  const notificationsEnabled = formData.get("notificationsEnabled") === "on";

  const supabase = await createClient();
  const { error } = await supabase.from("society_settings").upsert({
    id: 1,
    name: validated.data.name,
    due_day: validated.data.dueDay,
    opening_cash: validated.data.openingCash,
    opening_bank: validated.data.openingBank,
    opening_date: validated.data.openingDate,
    notifications_enabled: notificationsEnabled,
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  revalidateBillingPaths();
  return { ok: true, message: "Society settings saved." };
}

export async function generateMonthlyChargesAction(input: {
  month: string;
}): Promise<BillingActionResult> {
  const adminCheck = await verifyActiveAdmin();
  if (!adminCheck.ok) return adminCheck;

  const period = normalizeMonthInput(input.month);
  if (!period) {
    return { ok: false, error: "Select a valid month." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("generate_monthly_charges", {
    p_month: period,
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  const summary = data as {
    created_count?: number;
    skipped_count?: number;
    advance_applied?: string | number;
  };

  revalidateBillingPaths();
  return {
    ok: true,
    message: `Created ${summary.created_count ?? 0} charge(s), skipped ${summary.skipped_count ?? 0} existing. Advance applied: ${formatInr(summary.advance_applied ?? "0.00")}.`,
  };
}

export async function addArrearsAction(
  _prev: BillingActionResult,
  formData: FormData,
): Promise<BillingActionResult> {
  const adminCheck = await verifyActiveAdmin();
  if (!adminCheck.ok) return adminCheck;

  const validated = validateArrearsInput({
    flatId: String(formData.get("flatId") ?? ""),
    amount: String(formData.get("amount") ?? ""),
    asOfDate: String(formData.get("asOfDate") ?? ""),
  });

  if (!validated.ok) return { ok: false, error: validated.error };

  const supabase = await createClient();
  const { error } = await supabase.rpc("add_arrears", {
    p_flat_id: validated.data.flatId,
    p_amount: validated.data.amount,
    p_as_of_date: validated.data.asOfDate,
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  revalidateBillingPaths();
  return { ok: true, message: "Old arrears added." };
}

export async function recordPaymentAction(
  _prev: BillingActionResult,
  formData: FormData,
): Promise<BillingActionResult> {
  const adminCheck = await verifyActiveAdmin();
  if (!adminCheck.ok) return adminCheck;

  const validated = validatePaymentInput({
    flatId: String(formData.get("flatId") ?? ""),
    amount: String(formData.get("amount") ?? ""),
    paidOn: String(formData.get("paidOn") ?? ""),
    method: String(formData.get("method") ?? ""),
    referenceNo: String(formData.get("referenceNo") ?? ""),
    requestId: String(formData.get("requestId") ?? ""),
  });

  if (!validated.ok) return { ok: false, error: validated.error };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("record_payment", {
    p_flat_id: validated.data.flatId,
    p_amount: validated.data.amount,
    p_paid_on: validated.data.paidOn,
    p_method: validated.data.method,
    p_reference_no: validated.data.referenceNo,
    p_request_id: validated.data.requestId,
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  const result = data as {
    payment_id: string;
    receipt_no: string;
    allocated_amount: string | number;
    advance_remaining: string | number;
    duplicate?: boolean;
  };

  revalidateBillingPaths();

  if (result.duplicate) {
    return {
      ok: true,
      paymentId: result.payment_id,
      receiptNo: result.receipt_no,
      message: `Payment was already recorded (${result.receipt_no}).`,
    };
  }

  return {
    ok: true,
    paymentId: result.payment_id,
    receiptNo: result.receipt_no,
    message: `Payment saved (${result.receipt_no}). Allocated ${formatInr(result.allocated_amount)}, advance ${formatInr(result.advance_remaining)}.`,
  };
}

export async function voidPaymentAction(input: {
  paymentId: string;
  reason: string;
}): Promise<BillingActionResult> {
  const adminCheck = await verifyActiveAdmin();
  if (!adminCheck.ok) return adminCheck;

  const validated = validateVoidInput(input);
  if (!validated.ok) return { ok: false, error: validated.error };

  const supabase = await createClient();
  const { error } = await supabase.rpc("void_payment", {
    p_payment_id: validated.data.paymentId,
    p_reason: validated.data.reason,
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  revalidateBillingPaths();
  revalidatePath(`/admin/payments/${validated.data.paymentId}/receipt`);
  return { ok: true, message: "Payment voided and remaining advance re-applied." };
}

export async function fetchFlatDuesAction(flatId: string): Promise<{
  ok: boolean;
  error?: string;
  charges: Array<{
    charge_id: string;
    period: string;
    type: "monthly" | "arrears";
    due_date: string;
    amount: string;
    paid: string;
    pending: string;
    status: "unpaid" | "partially_paid";
  }>;
  totalPending: string;
  advanceAmount: string;
}> {
  const adminCheck = await verifyActiveAdmin();
  if (!adminCheck.ok) {
    return { ok: false, error: adminCheck.error, charges: [], totalPending: "0.00", advanceAmount: "0.00" };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_flat_dues", {
    p_flat_id: flatId,
  });

  if (error || !data) {
    return {
      ok: false,
      error: error?.message ?? "Could not load dues.",
      charges: [],
      totalPending: "0.00",
      advanceAmount: "0.00",
    };
  }

  const payload = data as {
    charges: Array<{
      charge_id: string;
      period: string;
      type: "monthly" | "arrears";
      due_date: string;
      amount: string | number;
      paid: string | number;
      pending: string | number;
      status: "unpaid" | "partially_paid";
    }>;
    total_pending: string | number;
    advance_amount: string | number;
  };

  return {
    ok: true,
    charges: (payload.charges ?? []).map((c) => ({
      ...c,
      amount: String(c.amount),
      paid: String(c.paid),
      pending: String(c.pending),
    })),
    totalPending: String(payload.total_pending ?? "0.00"),
    advanceAmount: String(payload.advance_amount ?? "0.00"),
  };
}
