import { Suspense } from "react";
import { AdminDashboardClient } from "@/features/dashboard/admin-dashboard-client";
import { getAdminDashboardDetails } from "@/features/dashboard/queries";
import { normalizeMonthParam } from "@/features/expenses/validation";
import { requireAdmin } from "@/lib/auth/session";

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

async function AdminDashboardContent({ searchParams }: Props) {
  await requireAdmin();
  const params = await searchParams;
  const selectedMonth =
    normalizeMonthParam(params.month ?? "") ?? getCurrentMonthKolkata();

  const data = await getAdminDashboardDetails(selectedMonth);
  if (!data) {
    return (
      <div className="mx-auto max-w-5xl rounded-md border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
        Could not load dashboard totals. Please check that Phase 6 database
        migrations have been applied.
      </div>
    );
  }

  return <AdminDashboardClient data={data} selectedMonth={selectedMonth} />;
}

export default function AdminDashboardPage({ searchParams }: Props) {
  return (
    <Suspense
      fallback={<p className="text-sm text-muted-foreground">Loading...</p>}
    >
      <AdminDashboardContent searchParams={searchParams} />
    </Suspense>
  );
}
