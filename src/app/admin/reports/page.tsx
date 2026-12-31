import { Suspense } from "react";
import { AdminReportsClient } from "@/features/reports/admin-reports-client";
import { getAdminReportData } from "@/features/reports/queries";
import {
  getFinancialYearOptions,
  normalizeReportPeriod,
} from "@/features/reports/service";
import { requireAdmin } from "@/lib/auth/session";

type Props = {
  searchParams: Promise<{ mode?: string; value?: string }>;
};

function getCurrentMonthKolkata() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
  }).format(new Date());
}

async function AdminReportsContent({ searchParams }: Props) {
  await requireAdmin();
  const params = await searchParams;
  const currentMonth = getCurrentMonthKolkata();
  const period = normalizeReportPeriod(
    params.mode ?? "month",
    params.value ?? "",
    currentMonth,
  );

  const report = await getAdminReportData(period.mode, period.value);
  if (!report) {
    return (
      <div className="mx-auto max-w-5xl rounded-md border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
        Could not load reports. Please check that Phase 7 database migrations
        have been applied.
      </div>
    );
  }

  return (
    <AdminReportsClient
      report={report}
      fyOptions={getFinancialYearOptions(currentMonth)}
      currentMonth={currentMonth}
    />
  );
}

export default function AdminReportsPage({ searchParams }: Props) {
  return (
    <Suspense
      fallback={<p className="text-sm text-muted-foreground">Loading...</p>}
    >
      <AdminReportsContent searchParams={searchParams} />
    </Suspense>
  );
}
