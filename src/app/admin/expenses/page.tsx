import { Suspense } from "react";
import { ExpensesAdminClient } from "@/features/expenses/expenses-admin-client";
import {
  getAdminExpenses,
  getExpenseCategories,
} from "@/features/expenses/queries";
import { normalizeMonthParam } from "@/features/expenses/validation";
import { requireAdmin } from "@/lib/auth/session";

type Props = {
  searchParams: Promise<{ month?: string; category?: string }>;
};

function getTodayKolkata() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

async function ExpensesContent({ searchParams }: Props) {
  await requireAdmin();
  const params = await searchParams;
  const today = getTodayKolkata();
  const selectedMonth =
    normalizeMonthParam(params.month ?? "") ?? today.slice(0, 7);
  const selectedCategoryId = params.category?.trim() || "all";

  const [categories, expensesResult] = await Promise.all([
    getExpenseCategories(),
    getAdminExpenses({ month: selectedMonth, categoryId: selectedCategoryId }),
  ]);

  return (
    <ExpensesAdminClient
      selectedMonth={selectedMonth}
      selectedCategoryId={selectedCategoryId}
      todayKolkata={today}
      categories={categories}
      expenses={expensesResult.items}
      activeTotal={expensesResult.activeTotal}
    />
  );
}

export default function AdminExpensesPage({ searchParams }: Props) {
  return (
    <div className="mx-auto max-w-5xl">
      <Suspense
        fallback={<p className="text-sm text-muted-foreground">Loading...</p>}
      >
        <ExpensesContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
