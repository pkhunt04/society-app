import { Suspense } from "react";
import { OtherIncomeClient } from "@/features/expenses/other-income-client";
import { getAdminOtherIncome } from "@/features/expenses/queries";
import { normalizeMonthParam } from "@/features/expenses/validation";
import { requireAdmin } from "@/lib/auth/session";

type Props = {
  searchParams: Promise<{ month?: string }>;
};

function getTodayKolkata() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

async function OtherIncomeContent({ searchParams }: Props) {
  await requireAdmin();
  const params = await searchParams;
  const today = getTodayKolkata();
  const selectedMonth =
    normalizeMonthParam(params.month ?? "") ?? today.slice(0, 7);

  const result = await getAdminOtherIncome(selectedMonth);

  return (
    <OtherIncomeClient
      selectedMonth={selectedMonth}
      todayKolkata={today}
      items={result.items}
      activeTotal={result.activeTotal}
    />
  );
}

export default function AdminOtherIncomePage({ searchParams }: Props) {
  return (
    <div className="mx-auto max-w-5xl">
      <Suspense
        fallback={<p className="text-sm text-muted-foreground">Loading...</p>}
      >
        <OtherIncomeContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
