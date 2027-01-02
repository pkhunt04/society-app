"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { getAuthContext } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  assertActiveAdmin,
  guardCategoryAction,
  guardCreateExpenseAction,
  guardCreateOtherIncomeAction,
  guardUpdateExpenseAction,
  guardUpdateOtherIncomeAction,
  guardVoidAction,
  type Actor,
} from "./service";
import { validateBillFile } from "./validation";

export type ExpenseActionResult = {
  ok: boolean;
  error?: string;
  message?: string;
};

const BUCKET_NAME = "expense-bills";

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

function revalidateExpensePaths() {
  revalidatePath("/admin", "layout");
  revalidatePath("/member", "layout");
  revalidatePath("/admin/expenses");
  revalidatePath("/admin/other-income");
  revalidatePath("/admin/notifications");
  revalidatePath("/member/expenses");
  revalidatePath("/member/notifications");
}

async function validateAndUploadBill(
  expenseId: string,
  file: File,
): Promise<
  | { ok: true; path: string }
  | { ok: false; error: string }
> {
  const arrayBuffer = await file.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);

  const check = validateBillFile({
    name: file.name,
    size: file.size,
    bytes,
  });
  if (!check.ok) {
    return check;
  }

  const storagePath = `expenses/${expenseId}/${randomUUID()}.${check.ext}`;
  const admin = createAdminClient();
  const { error } = await admin.storage
    .from(BUCKET_NAME)
    .upload(storagePath, bytes, {
      contentType: check.contentType,
      upsert: false,
    });

  if (error) {
    return { ok: false, error: "Could not upload bill file." };
  }

  return { ok: true, path: storagePath };
}

function extractOptionalFile(formData: FormData): File | null {
  const raw = formData.get("billFile");
  if (raw instanceof File && raw.size > 0) {
    return raw;
  }
  return null;
}

export async function createCategoryAction(
  _prev: ExpenseActionResult,
  formData: FormData,
): Promise<ExpenseActionResult> {
  const actor = await getActor();
  const checked = guardCategoryAction(actor, String(formData.get("name") ?? ""));
  if (!checked.ok) return { ok: false, error: checked.error };

  const supabase = await createClient();
  const { error } = await supabase
    .from("expense_categories")
    .insert({ name: checked.name, is_active: true });

  if (error) {
    if (error.code === "23505") {
      return { ok: false, error: "A category with this name already exists." };
    }
    return { ok: false, error: error.message };
  }

  revalidateExpensePaths();
  return { ok: true, message: "Category added." };
}

export async function updateCategoryAction(input: {
  id: string;
  name: string;
}): Promise<ExpenseActionResult> {
  const actor = await getActor();
  const checked = guardCategoryAction(actor, input.name);
  if (!checked.ok) return { ok: false, error: checked.error };

  const supabase = await createClient();
  const { error } = await supabase
    .from("expense_categories")
    .update({ name: checked.name })
    .eq("id", input.id);

  if (error) {
    if (error.code === "23505") {
      return { ok: false, error: "A category with this name already exists." };
    }
    return { ok: false, error: error.message };
  }

  revalidateExpensePaths();
  return { ok: true, message: "Category updated." };
}

export async function setCategoryActiveAction(input: {
  id: string;
  isActive: boolean;
}): Promise<ExpenseActionResult> {
  const actor = await getActor();
  const authError = assertActiveAdmin(actor);
  if (authError) return { ok: false, error: authError };

  const supabase = await createClient();
  const { error } = await supabase
    .from("expense_categories")
    .update({ is_active: input.isActive })
    .eq("id", input.id);

  if (error) return { ok: false, error: error.message };

  revalidateExpensePaths();
  return {
    ok: true,
    message: input.isActive ? "Category reactivated." : "Category deactivated.",
  };
}

export async function createExpenseAction(
  _prev: ExpenseActionResult,
  formData: FormData,
): Promise<ExpenseActionResult> {
  const actor = await getActor();
  const checked = guardCreateExpenseAction(actor, {
    title: String(formData.get("title") ?? ""),
    categoryId: String(formData.get("categoryId") ?? ""),
    amount: String(formData.get("amount") ?? ""),
    expenseDate: String(formData.get("expenseDate") ?? ""),
    method: String(formData.get("method") ?? ""),
    description: String(formData.get("description") ?? ""),
  });
  if (!checked.ok || !actor) return { ok: false, error: checked.ok ? "Unauthorized." : checked.error };

  const expenseId = randomUUID();
  const billFile = extractOptionalFile(formData);
  let receiptPath: string | null = null;

  if (billFile) {
    const upload = await validateAndUploadBill(expenseId, billFile);
    if (!upload.ok) return { ok: false, error: upload.error };
    receiptPath = upload.path;
  }

  const supabase = await createClient();
  const { error } = await supabase.from("expenses").insert({
    id: expenseId,
    title: checked.data.title,
    category_id: checked.data.categoryId,
    amount: checked.data.amount,
    expense_date: checked.data.expenseDate,
    method: checked.data.method,
    description: checked.data.description,
    receipt_path: receiptPath,
    status: "active",
    created_by: actor.userId,
  });

  if (error) {
    // Only clean up an upload whose expense row was never saved.
    if (receiptPath) {
      const admin = createAdminClient();
      await admin.storage.from(BUCKET_NAME).remove([receiptPath]);
    }
    return { ok: false, error: error.message };
  }

  revalidateExpensePaths();
  return { ok: true, message: "Expense added." };
}

export async function updateExpenseAction(
  _prev: ExpenseActionResult,
  formData: FormData,
): Promise<ExpenseActionResult> {
  const actor = await getActor();
  const expenseId = String(formData.get("expenseId") ?? "").trim();
  if (!expenseId) return { ok: false, error: "Expense not found." };

  const checked = guardUpdateExpenseAction(actor, {
    title: String(formData.get("title") ?? ""),
    categoryId: String(formData.get("categoryId") ?? ""),
    amount: String(formData.get("amount") ?? ""),
    expenseDate: String(formData.get("expenseDate") ?? ""),
    method: String(formData.get("method") ?? ""),
    description: String(formData.get("description") ?? ""),
    editReason: String(formData.get("editReason") ?? ""),
  });
  if (!checked.ok) return { ok: false, error: checked.error };

  const billFile = extractOptionalFile(formData);
  let newReceiptPath: string | null = null;

  // Replacing a bill uploads a brand-new file and keeps the old file for history.
  if (billFile) {
    const upload = await validateAndUploadBill(expenseId, billFile);
    if (!upload.ok) return { ok: false, error: upload.error };
    newReceiptPath = upload.path;
  }

  const supabase = await createClient();
  const updatePayload: Record<string, string | null> = {
    title: checked.data.title,
    category_id: checked.data.categoryId,
    amount: checked.data.amount,
    expense_date: checked.data.expenseDate,
    method: checked.data.method,
    description: checked.data.description,
    last_edit_reason: checked.data.editReason,
  };

  if (newReceiptPath) {
    updatePayload.receipt_path = newReceiptPath;
  }

  const { error } = await supabase
    .from("expenses")
    .update(updatePayload)
    .eq("id", expenseId);

  if (error) {
    if (newReceiptPath) {
      const admin = createAdminClient();
      await admin.storage.from(BUCKET_NAME).remove([newReceiptPath]);
    }
    return { ok: false, error: error.message };
  }

  revalidateExpensePaths();
  return {
    ok: true,
    message: newReceiptPath
      ? "Expense updated with new bill (previous bill kept in history)."
      : "Expense updated.",
  };
}

export async function voidExpenseAction(input: {
  expenseId: string;
  reason: string;
}): Promise<ExpenseActionResult> {
  const actor = await getActor();
  const checked = guardVoidAction(actor, input.reason);
  if (!checked.ok || !actor) {
    return { ok: false, error: checked.ok ? "Unauthorized." : checked.error };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("expenses")
    .update({
      status: "void",
      void_reason: checked.reason,
      voided_at: new Date().toISOString(),
      voided_by: actor.userId,
    })
    .eq("id", input.expenseId)
    .eq("status", "active");

  if (error) return { ok: false, error: error.message };

  revalidateExpensePaths();
  return { ok: true, message: "Expense voided." };
}

export async function createOtherIncomeAction(
  _prev: ExpenseActionResult,
  formData: FormData,
): Promise<ExpenseActionResult> {
  const actor = await getActor();
  const checked = guardCreateOtherIncomeAction(actor, {
    title: String(formData.get("title") ?? ""),
    amount: String(formData.get("amount") ?? ""),
    receivedOn: String(formData.get("receivedOn") ?? ""),
    method: String(formData.get("method") ?? ""),
    referenceNo: String(formData.get("referenceNo") ?? ""),
  });
  if (!checked.ok || !actor) {
    return { ok: false, error: checked.ok ? "Unauthorized." : checked.error };
  }

  const supabase = await createClient();
  const { error } = await supabase.from("other_income").insert({
    title: checked.data.title,
    amount: checked.data.amount,
    received_on: checked.data.receivedOn,
    method: checked.data.method,
    reference_no: checked.data.referenceNo,
    status: "active",
    created_by: actor.userId,
  });

  if (error) return { ok: false, error: error.message };

  revalidateExpensePaths();
  return { ok: true, message: "Other income added." };
}

export async function updateOtherIncomeAction(
  _prev: ExpenseActionResult,
  formData: FormData,
): Promise<ExpenseActionResult> {
  const actor = await getActor();
  const incomeId = String(formData.get("incomeId") ?? "").trim();
  if (!incomeId) return { ok: false, error: "Income record not found." };

  const checked = guardUpdateOtherIncomeAction(actor, {
    title: String(formData.get("title") ?? ""),
    amount: String(formData.get("amount") ?? ""),
    receivedOn: String(formData.get("receivedOn") ?? ""),
    method: String(formData.get("method") ?? ""),
    referenceNo: String(formData.get("referenceNo") ?? ""),
    editReason: String(formData.get("editReason") ?? ""),
  });
  if (!checked.ok) return { ok: false, error: checked.error };

  const supabase = await createClient();
  const { error } = await supabase
    .from("other_income")
    .update({
      title: checked.data.title,
      amount: checked.data.amount,
      received_on: checked.data.receivedOn,
      method: checked.data.method,
      reference_no: checked.data.referenceNo,
      last_edit_reason: checked.data.editReason,
    })
    .eq("id", incomeId);

  if (error) return { ok: false, error: error.message };

  revalidateExpensePaths();
  return { ok: true, message: "Income record updated." };
}

export async function voidOtherIncomeAction(input: {
  incomeId: string;
  reason: string;
}): Promise<ExpenseActionResult> {
  const actor = await getActor();
  const checked = guardVoidAction(actor, input.reason);
  if (!checked.ok || !actor) {
    return { ok: false, error: checked.ok ? "Unauthorized." : checked.error };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("other_income")
    .update({
      status: "void",
      void_reason: checked.reason,
      voided_at: new Date().toISOString(),
      voided_by: actor.userId,
    })
    .eq("id", input.incomeId)
    .eq("status", "active");

  if (error) return { ok: false, error: error.message };

  revalidateExpensePaths();
  return { ok: true, message: "Income record voided." };
}
