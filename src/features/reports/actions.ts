"use server";

import { revalidatePath } from "next/cache";
import { getAuthContext } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

export type ClosingActionResult = {
  ok: boolean;
  error?: string;
  message?: string;
};

async function requireAdminActor() {
  const auth = await getAuthContext();
  if (!auth || auth.role !== "admin" || !auth.isActive || auth.mustChangePassword) {
    return { ok: false as const, error: "Only an active admin can perform this action." };
  }
  return { ok: true as const };
}

function revalidateAll() {
  revalidatePath("/admin");
  revalidatePath("/admin/closing");
  revalidatePath("/admin/reports");
  revalidatePath("/admin/charges");
  revalidatePath("/admin/payments");
  revalidatePath("/admin/expenses");
  revalidatePath("/admin/other-income");
  revalidatePath("/admin/transfers");
  revalidatePath("/member");
  revalidatePath("/member/summary");
  revalidatePath("/member/reports");
}

export async function closeMonthAction(input: {
  month: string;
}): Promise<ClosingActionResult> {
  const adminCheck = await requireAdminActor();
  if (!adminCheck.ok) return adminCheck;

  if (!/^\d{4}-\d{2}$/.test(input.month.trim())) {
    return { ok: false, error: "Invalid month format." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("close_month", {
    p_month: `${input.month.trim()}-01`,
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  revalidateAll();
  return {
    ok: true,
    message: `Month ${input.month} is now closed and its snapshot is permanently locked.`,
  };
}

export async function reverseClosedEntryAction(
  _prev: ClosingActionResult,
  formData: FormData,
): Promise<ClosingActionResult> {
  const adminCheck = await requireAdminActor();
  if (!adminCheck.ok) return adminCheck;

  const target = String(formData.get("target") ?? "");
  const [tableName, recordId] = target.split(":");
  const reversalDate = String(formData.get("reversalDate") ?? "").trim();
  const reason = String(formData.get("reason") ?? "").trim();

  if (!tableName || !recordId) {
    return { ok: false, error: "Select a closed-month entry to reverse." };
  }
  if (!reversalDate) {
    return { ok: false, error: "Enter a reversal date in an open month." };
  }
  if (!reason) {
    return { ok: false, error: "A reason is required for a reversal." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("reverse_closed_entry", {
    p_table_name: tableName,
    p_record_id: recordId,
    p_reversal_date: reversalDate,
    p_reason: reason,
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  revalidateAll();
  return {
    ok: true,
    message: "Linked reversal recorded in the open month. Closed month report is unchanged.",
  };
}
