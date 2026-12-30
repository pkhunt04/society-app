import "server-only";
import { createClient } from "@/lib/supabase/server";
import { calculateActiveTotal } from "./service";
import { getMonthDateRange, type MoneyMethod } from "./validation";

export type CategoryItem = {
  id: string;
  name: string;
  isActive: boolean;
};

export type AuditEntryItem = {
  id: string;
  action: string;
  createdAt: string;
  oldData: Record<string, unknown> | null;
  newData: Record<string, unknown> | null;
};

export type ExpenseItem = {
  id: string;
  title: string;
  categoryId: string;
  categoryName: string;
  amount: string;
  expenseDate: string;
  method: MoneyMethod;
  description: string | null;
  receiptPath: string | null;
  status: "active" | "void";
  voidReason: string | null;
  history: AuditEntryItem[];
};

export type OtherIncomeItem = {
  id: string;
  title: string;
  amount: string;
  receivedOn: string;
  method: MoneyMethod;
  referenceNo: string | null;
  status: "active" | "void";
  voidReason: string | null;
  history: AuditEntryItem[];
};

export async function getExpenseCategories(): Promise<CategoryItem[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("expense_categories")
    .select("id, name, is_active")
    .order("name", { ascending: true });

  return (data ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    isActive: Boolean(row.is_active),
  }));
}

export async function getAdminExpenses(input: {
  month: string;
  categoryId?: string;
}): Promise<{ items: ExpenseItem[]; activeTotal: string }> {
  const supabase = await createClient();
  const { startDate, endDate } = getMonthDateRange(input.month);

  let query = supabase
    .from("expenses")
    .select(
      "id, title, category_id, amount, expense_date, method, description, receipt_path, status, void_reason",
    )
    .gte("expense_date", startDate)
    .lte("expense_date", endDate)
    .order("expense_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (input.categoryId && input.categoryId !== "all") {
    query = query.eq("category_id", input.categoryId);
  }

  const [{ data: rows }, { data: categories }] = await Promise.all([
    query,
    supabase.from("expense_categories").select("id, name"),
  ]);

  const categoryMap = new Map<string, string>();
  for (const cat of categories ?? []) {
    categoryMap.set(cat.id, cat.name);
  }

  const expenseIds = (rows ?? []).map((r) => r.id);
  const historyByRecord = new Map<string, AuditEntryItem[]>();

  if (expenseIds.length > 0) {
    const { data: logs } = await supabase
      .from("audit_log")
      .select("id, record_id, action, created_at, old_data, new_data")
      .eq("table_name", "expenses")
      .in("record_id", expenseIds)
      .order("created_at", { ascending: false });

    for (const log of logs ?? []) {
      const list = historyByRecord.get(log.record_id) ?? [];
      list.push({
        id: log.id,
        action: log.action,
        createdAt: String(log.created_at),
        oldData: (log.old_data as Record<string, unknown> | null) ?? null,
        newData: (log.new_data as Record<string, unknown> | null) ?? null,
      });
      historyByRecord.set(log.record_id, list);
    }
  }

  const items: ExpenseItem[] = (rows ?? []).map((row) => ({
    id: row.id,
    title: row.title,
    categoryId: row.category_id,
    categoryName: categoryMap.get(row.category_id) ?? "Uncategorized",
    amount: String(row.amount),
    expenseDate: String(row.expense_date),
    method: row.method as MoneyMethod,
    description: row.description,
    receiptPath: row.receipt_path,
    status: row.status === "void" ? "void" : "active",
    voidReason: row.void_reason,
    history: historyByRecord.get(row.id) ?? [],
  }));

  return { items, activeTotal: calculateActiveTotal(items) };
}

export async function getMemberExpenses(month: string): Promise<{
  items: Array<{
    id: string;
    title: string;
    categoryName: string;
    amount: string;
    expenseDate: string;
    description: string | null;
    hasBill: boolean;
  }>;
  total: string;
}> {
  const supabase = await createClient();
  const { startDate, endDate } = getMonthDateRange(month);

  const [{ data: rows }, { data: categories }] = await Promise.all([
    supabase
      .from("expenses")
      .select("id, title, category_id, amount, expense_date, description, receipt_path, status")
      .eq("status", "active")
      .gte("expense_date", startDate)
      .lte("expense_date", endDate)
      .order("expense_date", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase.from("expense_categories").select("id, name"),
  ]);

  const categoryMap = new Map<string, string>();
  for (const cat of categories ?? []) {
    categoryMap.set(cat.id, cat.name);
  }

  const activeRows = (rows ?? []).filter((r) => r.status === "active");
  const total = calculateActiveTotal(
    activeRows.map((r) => ({ amount: String(r.amount), status: "active" as const })),
  );

  return {
    items: activeRows.map((row) => ({
      id: row.id,
      title: row.title,
      categoryName: categoryMap.get(row.category_id) ?? "General",
      amount: String(row.amount),
      expenseDate: String(row.expense_date),
      description: row.description,
      hasBill: Boolean(row.receipt_path),
    })),
    total,
  };
}

export async function getAdminOtherIncome(month: string): Promise<{
  items: OtherIncomeItem[];
  activeTotal: string;
}> {
  const supabase = await createClient();
  const { startDate, endDate } = getMonthDateRange(month);

  const { data: rows } = await supabase
    .from("other_income")
    .select("id, title, amount, received_on, method, reference_no, status, void_reason")
    .gte("received_on", startDate)
    .lte("received_on", endDate)
    .order("received_on", { ascending: false })
    .order("created_at", { ascending: false });

  const incomeIds = (rows ?? []).map((r) => r.id);
  const historyByRecord = new Map<string, AuditEntryItem[]>();

  if (incomeIds.length > 0) {
    const { data: logs } = await supabase
      .from("audit_log")
      .select("id, record_id, action, created_at, old_data, new_data")
      .eq("table_name", "other_income")
      .in("record_id", incomeIds)
      .order("created_at", { ascending: false });

    for (const log of logs ?? []) {
      const list = historyByRecord.get(log.record_id) ?? [];
      list.push({
        id: log.id,
        action: log.action,
        createdAt: String(log.created_at),
        oldData: (log.old_data as Record<string, unknown> | null) ?? null,
        newData: (log.new_data as Record<string, unknown> | null) ?? null,
      });
      historyByRecord.set(log.record_id, list);
    }
  }

  const items: OtherIncomeItem[] = (rows ?? []).map((row) => ({
    id: row.id,
    title: row.title,
    amount: String(row.amount),
    receivedOn: String(row.received_on),
    method: row.method as MoneyMethod,
    referenceNo: row.reference_no,
    status: row.status === "void" ? "void" : "active",
    voidReason: row.void_reason,
    history: historyByRecord.get(row.id) ?? [],
  }));

  return { items, activeTotal: calculateActiveTotal(items) };
}
