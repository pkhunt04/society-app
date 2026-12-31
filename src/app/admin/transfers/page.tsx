import { Suspense } from "react";
import {
  getAdminTransfers,
  getSocietyMonthTotals,
} from "@/features/dashboard/queries";
import { TransfersClient } from "@/features/dashboard/transfers-client";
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

async function TransfersContent({ searchParams }: Props) {
  await requireAdmin();
  const params = await searchParams;
  const today = getTodayKolkata();
  const selectedMonth =
    normalizeMonthParam(params.month ?? "") ?? today.slice(0, 7);

  const [totals, transfers] = await Promise.all([
    getSocietyMonthTotals(selectedMonth),
    getAdminTransfers(selectedMonth),
  ]);

  return (
    <TransfersClient
      selectedMonth={selectedMonth}
      todayKolkata={today}
      totals={totals}
      transfers={transfers}
    />
  );
}

export default function AdminTransfersPage({ searchParams }: Props) {
  return (
    <Suspense
      fallback={<p className="text-sm text-muted-foreground">Loading...</p>}
    >
      <TransfersContent searchParams={searchParams} />
    </Suspense>
  );
}
