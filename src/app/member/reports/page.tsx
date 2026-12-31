import { Suspense } from "react";
import { MemberReportsClient } from "@/features/reports/member-reports-client";
import { getMemberReportData } from "@/features/reports/queries";
import {
  getFinancialYearOptions,
  normalizeReportPeriod,
} from "@/features/reports/service";
import { requireMemberAccess } from "@/lib/auth/session";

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

async function MemberReportsContent({ searchParams }: Props) {
  await requireMemberAccess();
  const params = await searchParams;
  const currentMonth = getCurrentMonthKolkata();
  const period = normalizeReportPeriod(
    params.mode ?? "month",
    params.value ?? "",
    currentMonth,
  );

  const report = await getMemberReportData(period.mode, period.value);
  if (!report) {
    return (
      <div className="mx-auto max-w-2xl rounded-md border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
        Could not load reports. Please try again later.
      </div>
    );
  }

  return (
    <MemberReportsClient
      report={report}
      fyOptions={getFinancialYearOptions(currentMonth)}
      currentMonth={currentMonth}
    />
  );
}

export default function MemberReportsPage({ searchParams }: Props) {
  return (
    <Suspense
      fallback={<p className="text-sm text-muted-foreground">Loading...</p>}
    >
      <MemberReportsContent searchParams={searchParams} />
    </Suspense>
  );
}
