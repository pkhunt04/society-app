import { Suspense } from "react";
import { ClosingClient } from "@/features/reports/closing-client";
import { getClosingOverview } from "@/features/reports/queries";
import { requireAdmin } from "@/lib/auth/session";

function getTodayKolkata() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

async function ClosingContent() {
  await requireAdmin();
  const today = getTodayKolkata();
  const currentMonthIst = today.slice(0, 7);
  const overview = await getClosingOverview(currentMonthIst);

  return (
    <ClosingClient
      openingMonth={overview.openingMonth}
      nextClosableMonth={overview.nextClosableMonth}
      reviewTotals={overview.reviewTotals}
      closedMonths={overview.closedMonths}
      reversalCandidates={overview.reversalCandidates}
      todayKolkata={today}
    />
  );
}

export default function AdminClosingPage() {
  return (
    <Suspense
      fallback={<p className="text-sm text-muted-foreground">Loading...</p>}
    >
      <ClosingContent />
    </Suspense>
  );
}
