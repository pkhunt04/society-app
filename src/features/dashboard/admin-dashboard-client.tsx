import Link from "next/link";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { PAYMENT_METHOD_LABELS } from "@/features/billing/validation";
import type { AdminDashboardData } from "@/features/dashboard/queries";
import { MonthSelector } from "@/features/dashboard/month-selector";
import { formatInr } from "@/lib/money";

function MetricCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <Card>
      <CardContent className="space-y-1 pt-4">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <p className="text-xl font-semibold tracking-tight">{value}</p>
        {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      </CardContent>
    </Card>
  );
}

export function AdminDashboardClient({
  data,
  selectedMonth,
}: {
  data: AdminDashboardData;
  selectedMonth: string;
}) {
  const { totals, pendingFlats, recentPayments, recentExpenses } = data;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {totals.societyName}
          </h1>
          <p className="text-sm text-muted-foreground">
            Admin dashboard for {selectedMonth}
          </p>
        </div>
        <MonthSelector basePath="/admin" selectedMonth={selectedMonth} />
      </div>

      {!totals.settingsConfigured ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          Opening balances and due day are not configured yet. Go to{" "}
          <Link href="/admin/settings" className="underline">
            Settings
          </Link>{" "}
          to set them up.
        </p>
      ) : null}

      {/* Top KPI cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricCard
          label="Active flats"
          value={String(totals.activeFlats)}
        />
        <MetricCard
          label="Expected (month)"
          value={formatInr(totals.expected)}
          hint="Arrears excluded"
        />
        <MetricCard
          label="Collected (month)"
          value={formatInr(totals.collected)}
          hint={`Cash ${formatInr(totals.collectedCash)} · Bank ${formatInr(totals.collectedBank)}`}
        />
        <MetricCard
          label="Pending (month)"
          value={formatInr(totals.pendingForMonth)}
          hint={`Total incl. arrears: ${formatInr(totals.totalPending)}`}
        />
        <MetricCard
          label="Expenses (month)"
          value={formatInr(totals.expenses)}
          hint={`Cash ${formatInr(totals.expensesCash)} · Bank ${formatInr(totals.expensesBank)}`}
        />
        <MetricCard
          label="Available balance"
          value={formatInr(totals.availableBalance)}
          hint="All active entries from opening date"
        />
        <MetricCard
          label="Cash balance"
          value={formatInr(totals.availableCash)}
          hint={`Month opening: ${formatInr(totals.openingCash)}`}
        />
        <MetricCard
          label="Bank balance"
          value={formatInr(totals.availableBank)}
          hint={`Month opening: ${formatInr(totals.openingBank)}`}
        />
      </div>

      {/* Month cashflow reconciliation */}
      <Card>
        <CardHeader>
          <CardTitle>Month summary ({selectedMonth})</CardTitle>
          <CardDescription>
            Opening + maintenance collected + other income - expenses = closing.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
            <div>
              <p className="text-xs text-muted-foreground">Opening</p>
              <p className="font-medium">{formatInr(totals.openingBalance)}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Collected</p>
              <p className="font-medium">{formatInr(totals.collected)}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Other income</p>
              <p className="font-medium">{formatInr(totals.otherIncome)}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Expenses</p>
              <p className="font-medium">{formatInr(totals.expenses)}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Closing</p>
              <p className="font-semibold">{formatInr(totals.closingBalance)}</p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Pending flats list */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle>Pending flats</CardTitle>
              <CardDescription>
                All unpaid dues including arrears.
              </CardDescription>
            </div>
            <Link
              href="/admin/charges"
              className="text-xs font-medium text-muted-foreground underline hover:text-foreground"
            >
              View charges
            </Link>
          </div>
        </CardHeader>
        <CardContent>
          {pendingFlats.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No pending dues right now.
            </p>
          ) : (
            <div className="divide-y divide-border text-sm">
              {pendingFlats.map((flat) => (
                <div
                  key={flat.flatId}
                  className="flex items-center justify-between py-2.5"
                >
                  <Link
                    href={`/admin/flats/${flat.flatId}`}
                    className="font-medium hover:underline"
                  >
                    Flat {flat.flatNumber}
                  </Link>
                  <span className="font-semibold text-destructive">
                    {formatInr(flat.pending)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Recent payments & expenses */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle>Recent payments</CardTitle>
              <Link
                href="/admin/payments"
                className="text-xs font-medium text-muted-foreground underline hover:text-foreground"
              >
                All payments
              </Link>
            </div>
          </CardHeader>
          <CardContent>
            {recentPayments.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No payments recorded yet.
              </p>
            ) : (
              <div className="divide-y divide-border text-sm">
                {recentPayments.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-2 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium">
                        Flat {p.flatNumber} · {p.receiptNo}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {p.paidOn} · {PAYMENT_METHOD_LABELS[p.method]}
                      </p>
                    </div>
                    <Link
                      href={`/admin/payments/${p.id}/receipt`}
                      className="shrink-0 font-semibold hover:underline"
                    >
                      {formatInr(p.amount)}
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle>Recent expenses</CardTitle>
              <Link
                href="/admin/expenses"
                className="text-xs font-medium text-muted-foreground underline hover:text-foreground"
              >
                All expenses
              </Link>
            </div>
          </CardHeader>
          <CardContent>
            {recentExpenses.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No expenses recorded yet.
              </p>
            ) : (
              <div className="divide-y divide-border text-sm">
                {recentExpenses.map((e) => (
                  <div
                    key={e.id}
                    className="flex items-center justify-between gap-2 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium">{e.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {e.expenseDate} · {e.categoryName} ·{" "}
                        {PAYMENT_METHOD_LABELS[e.method]}
                      </p>
                    </div>
                    <span className="shrink-0 font-semibold">
                      {formatInr(e.amount)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
