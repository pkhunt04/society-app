import { NextRequest, NextResponse } from "next/server";
import { checkBillAccess } from "@/features/expenses/service";
import { getAuthContext } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";

const BUCKET_NAME = "expense-bills";
const SIGNED_URL_TTL_SECONDS = 60;

export async function GET(request: NextRequest) {
  const auth = await getAuthContext();
  if (!auth) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  const expenseId = request.nextUrl.searchParams.get("expenseId")?.trim() ?? "";
  if (!expenseId) {
    return NextResponse.json(
      { error: "Expense ID is required." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const admin = createAdminClient();
  const { data: expense, error: expenseError } = await admin
    .from("expenses")
    .select("id, status, receipt_path")
    .eq("id", expenseId)
    .maybeSingle();

  if (expenseError || !expense) {
    return NextResponse.json(
      { error: "Expense not found." },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }

  const requestedPath =
    request.nextUrl.searchParams.get("path")?.trim() ||
    expense.receipt_path ||
    "";

  if (!requestedPath) {
    return NextResponse.json(
      { error: "No bill attached to this expense." },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }

  const historicalPaths: string[] = [];
  if (auth.role === "admin" && requestedPath !== expense.receipt_path) {
    const { data: logs } = await admin
      .from("audit_log")
      .select("old_data, new_data")
      .eq("table_name", "expenses")
      .eq("record_id", expenseId);

    for (const log of logs ?? []) {
      const oldPath = (log.old_data as Record<string, unknown> | null)?.receipt_path;
      const newPath = (log.new_data as Record<string, unknown> | null)?.receipt_path;
      if (typeof oldPath === "string" && oldPath) historicalPaths.push(oldPath);
      if (typeof newPath === "string" && newPath) historicalPaths.push(newPath);
    }
  }

  const decision = checkBillAccess({
    actor: {
      userId: auth.userId,
      role: auth.role,
      isActive: auth.isActive,
      mustChangePassword: auth.mustChangePassword,
    },
    expenseStatus: expense.status === "void" ? "void" : "active",
    currentReceiptPath: expense.receipt_path,
    requestedPath,
    historicalPaths,
  });

  if (!decision.allowed) {
    return NextResponse.json(
      { error: decision.error },
      { status: decision.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  const { data: signed, error: signError } = await admin.storage
    .from(BUCKET_NAME)
    .createSignedUrl(requestedPath, SIGNED_URL_TTL_SECONDS);

  if (signError || !signed?.signedUrl) {
    return NextResponse.json(
      { error: "Could not open bill file." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }

  const response = NextResponse.redirect(signed.signedUrl, 307);
  response.headers.set("Cache-Control", "no-store");
  return response;
}
