import Link from "next/link";
import { Suspense } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MonthSelector } from "@/features/dashboard/month-selector";
import { getMemberHomeSummary } from "@/features/dashboard/queries";
import { normalizeMonthParam } from "@/features/expenses/validation";
import { getPublishedAnnouncements } from "@/features/notifications/queries";
import { requireMemberAccess } from "@/lib/auth/session";
import { formatInr } from "@/lib/money";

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

function StatusBadge({
  status,
}: {
  status: "paid" | "partially_paid" | "unpaid" | "no_charge";
}) {
  if (status === "paid") return <Badge>Paid</Badge>;
  if (status === "partially_paid") {
    return <Badge variant="secondary">Partially paid</Badge>;
  }
  if (status === "unpaid") return <Badge variant="destructive">Unpaid</Badge>;
  return <Badge variant="outline">No dues</Badge>;
}

async function MemberHomeContent({ searchParams }: Props) {
  await requireMemberAccess();
  const params = await searchParams;
  const selectedMonth =
    normalizeMonthParam(params.month ?? "") ?? getCurrentMonthKolkata();

  const [summary, announcements] = await Promise.all([
    getMemberHomeSummary(selectedMonth),
    getPublishedAnnouncements(),
  ]);
  if (!summary) {
    return (
      <div className="mx-auto max-w-2xl rounded-md border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
        Could not load your dashboard. Please try again later.
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {summary.totals.societyName}
          </h1>
          <p className="text-sm text-muted-foreground">
            {summary.flatNumber
              ? `Flat ${summary.flatNumber}`
              : "No active flat linked"}
          </p>
        </div>
        <MonthSelector basePath="/member" selectedMonth={selectedMonth} />
      </div>

      {/* Member's own status */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle>My account</CardTitle>
            <StatusBadge status={summary.myStatus} />
          </div>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-4 text-sm">
          <div>
            <p className="text-xs text-muted-foreground">My due amount</p>
            <p className="text-xl font-semibold">
              {formatInr(summary.myDue)}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Advance</p>
            <p className="text-xl font-semibold">
              {formatInr(summary.myAdvance)}
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Society balance (totals only) */}
      <Card>
        <CardHeader>
          <CardTitle>Society balance</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {!summary.totals.settingsConfigured ? (
            <p className="text-sm text-muted-foreground">
              Society opening balance has not been set yet.
            </p>
          ) : (
            <>
              <div>
                <p className="text-xs text-muted-foreground">
                  Available balance
                </p>
                <p className="text-2xl font-semibold">
                  {formatInr(summary.totals.availableBalance)}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-4 border-t border-border pt-3 text-sm">
                <div>
                  <p className="text-xs text-muted-foreground">Cash</p>
                  <p className="font-semibold">
                    {formatInr(summary.totals.availableCash)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Bank</p>
                  <p className="font-semibold">
                    {formatInr(summary.totals.availableBank)}
                  </p>
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Published announcements */}
      <Card>
        <CardHeader>
          <CardTitle>Announcements</CardTitle>
        </CardHeader>
        <CardContent>
          {announcements.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No announcements right now.
            </p>
          ) : (
            <div className="divide-y divide-border text-sm">
              {announcements.map((a) => (
                <div key={a.id} className="space-y-1 py-3 first:pt-0 last:pb-0">
                  <p className="font-semibold">{a.title}</p>
                  <p className="whitespace-pre-line text-muted-foreground">
                    {a.body}
                  </p>
                  {a.publishedAt ? (
                    <p className="text-xs text-muted-foreground">
                      {new Date(a.publishedAt).toLocaleString("en-IN", {
                        timeZone: "Asia/Kolkata",
                      })}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Quick links */}
      <div className="grid grid-cols-2 gap-3 text-sm">
        <Link
          href="/member/payments"
          className="rounded-lg border border-border bg-card p-3 font-medium hover:bg-muted"
        >
          My payments &amp; receipts
        </Link>
        <Link
          href={`/member/summary?month=${selectedMonth}`}
          className="rounded-lg border border-border bg-card p-3 font-medium hover:bg-muted"
        >
          Monthly summary
        </Link>
      </div>
    </div>
  );
}

export default function MemberDashboardPage({ searchParams }: Props) {
  return (
    <Suspense
      fallback={<p className="text-sm text-muted-foreground">Loading...</p>}
    >
      <MemberHomeContent searchParams={searchParams} />
    </Suspense>
  );
}
