import { Suspense } from "react";
import { MemberExpensesClient } from "@/features/expenses/member-expenses-client";
import { getMemberExpenses } from "@/features/expenses/queries";
import { normalizeMonthParam } from "@/features/expenses/validation";
import { requireMemberAccess } from "@/lib/auth/session";

type Props = {
  searchParams: Promise<{ month?: string }>;
};

function getCurrentMonthKolkata() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
  }).format(new Date());
}

async function MemberExpensesContent({ searchParams }: Props) {
  await requireMemberAccess();
  const params = await searchParams;
  const selectedMonth =
    normalizeMonthParam(params.month ?? "") ?? getCurrentMonthKolkata();

  const result = await getMemberExpenses(selectedMonth);

  return (
    <MemberExpensesClient
      selectedMonth={selectedMonth}
      total={result.total}
      items={result.items}
    />
  );
}

export default function MemberExpensesPage({ searchParams }: Props) {
  return (
    <Suspense
      fallback={<p className="text-sm text-muted-foreground">Loading...</p>}
    >
      <MemberExpensesContent searchParams={searchParams} />
    </Suspense>
  );
}
