"use server";

import { revalidatePath } from "next/cache";
import { getAuthContext } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import {
  validateTransferInput,
  validateVoidTransferInput,
  type Actor,
} from "./service";

export type TransferActionResult = {
  ok: boolean;
  error?: string;
  message?: string;
};

async function getActor(): Promise<Actor | null> {
  const auth = await getAuthContext();
  if (!auth) return null;
  return {
    userId: auth.userId,
    role: auth.role,
    isActive: auth.isActive,
    mustChangePassword: auth.mustChangePassword,
  };
}

function revalidateDashboardPaths() {
  revalidatePath("/admin");
  revalidatePath("/admin/transfers");
  revalidatePath("/member");
  revalidatePath("/member/summary");
}

export async function createTransferAction(
  _prev: TransferActionResult,
  formData: FormData,
): Promise<TransferActionResult> {
  const actor = await getActor();
  const checked = validateTransferInput(actor, {
    transferDate: String(formData.get("transferDate") ?? ""),
    amount: String(formData.get("amount") ?? ""),
    direction: String(formData.get("direction") ?? ""),
    note: String(formData.get("note") ?? ""),
  });

  if (!checked.ok || !actor) {
    return { ok: false, error: checked.ok ? "Unauthorized." : checked.error };
  }

  const supabase = await createClient();
  const { error } = await supabase.from("account_transfers").insert({
    transfer_date: checked.data.transferDate,
    amount: checked.data.amount,
    direction: checked.data.direction,
    note: checked.data.note,
    status: "active",
    created_by: actor.userId,
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  revalidateDashboardPaths();
  return {
    ok: true,
    message: "Transfer recorded. Total balance is unchanged.",
  };
}

export async function voidTransferAction(input: {
  transferId: string;
  reason: string;
}): Promise<TransferActionResult> {
  const actor = await getActor();
  const checked = validateVoidTransferInput(actor, input);
  if (!checked.ok || !actor) {
    return { ok: false, error: checked.ok ? "Unauthorized." : checked.error };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("account_transfers")
    .update({
      status: "void",
      void_reason: checked.data.reason,
      voided_at: new Date().toISOString(),
      voided_by: actor.userId,
    })
    .eq("id", checked.data.transferId)
    .eq("status", "active");

  if (error) {
    return { ok: false, error: error.message };
  }

  revalidateDashboardPaths();
  return { ok: true, message: "Transfer voided." };
}
