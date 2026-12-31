"use client";

import { useRouter } from "next/navigation";
import { Download, Printer } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AdminReportData } from "@/features/reports/queries";
import type { ReportMode } from "@/features/reports/service";
import { formatInr } from "@/lib/money";

const selectClassName =
  "flex h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

function CsvLink({
  type,
  mode,
  value,
}: {
  type: "summary" | "collections" | "pending" | "expenses" | "other-income";
  mode: ReportMode;
  value: string;
}) {
  return (
    <a
      href={`/api/reports/export?type=${type}&mode=${mode}&value=${encodeURIComponent(value)}`}
      className="inline-flex h-8 items-center rounded-md border border-input px-2.5 text-xs font-medium hover:bg-muted print:hidden"
    >
      <Download className="mr-1.5 size-3.5" />
      CSV
    </a>
  );
}

export function AdminReportsClient({
  report,
  fyOptions,
  currentMonth,
}: {
  report: AdminReportData;
  fyOptions: Array<{ value: string; label: string }>;
  currentMonth: string;
}) {
  const router = useRouter();
  const s = report.summary;

  function go(mode: ReportMode, value: string) {
    router.push(`/admin/reports?mode=${mode}&value=${encodeURIComponent(value)}`);
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">Reports</h1>
            {report.isClosed ? (
              <Badge>Closed snapshot</Badge>
            ) : (
              <Badge variant="outline">Open / live</Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            {report.societyName} · {report.label}
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          onClick={() => window.print()}
          className="print:hidden"
        >
          <Printer className="mr-2 size-4" />
          Print / Save PDF
        </Button>
      </div>

      {/* Period selector */}
      <div className="flex flex-wrap items-end gap-3 print:hidden">
        <div className="flex gap-1.5">
          <Button
            type="button"
            size="sm"
            variant={report.mode === "month" ? "default" : "outline"}
            onClick={() => go("month", report.mode === "month" ? report.value : currentMonth)}
          >
            By month
          </Button>
          <Button
            type="button"
            size="sm"
            variant={report.mode === "fy" ? "default" : "outline"}
            onClick={() => go("fy", fyOptions[0]?.value ?? currentMonth.slice(0, 4))}
          >
            Financial year (Apr–Mar)
          </Button>
        </div>

        {report.mode === "month" ? (
          <div className="space-y-1">
            <Label htmlFor="rep-month">Month</Label>
            <Input
              id="rep-month"
              type="month"
              value={report.value}
              onChange={(e) => {
                if (e.target.value) go("month", e.target.value);
              }}
            />
          </div>
        ) : (
          <div className="space-y-1">
            <Label htmlFor="rep-fy">Financial year</Label>
            <select
              id="rep-fy"
              value={report.value}
              onChange={(e) => go("fy", e.target.value)}
              className={selectClassName}
            >
              {fyOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* 1. Income & Expense Summary */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle>Income &amp; Expense Summary</CardTitle>
          <CsvLink type="summary" mode={report.mode} value={report.value} />
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border text-xs text-muted-foreground">
              <tr>
                <th className="py-2 pr-4">Line item</th>
                <th className="py-2 pr-4 text-right">Cash</th>
                <th className="py-2 pr-4 text-right">Bank</th>
                <th className="py-2 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              <tr>
                <td className="py-2 pr-4">Opening balance</td>
                <td className="py-2 pr-4 text-right">{formatInr(s.openingCash)}</td>
                <td className="py-2 pr-4 text-right">{formatInr(s.openingBank)}</td>
                <td className="py-2 text-right font-medium">{formatInr(s.openingBalance)}</td>
              </tr>
              <tr>
                <td className="py-2 pr-4">Maintenance collected</td>
                <td className="py-2 pr-4 text-right">{formatInr(s.collectedCash)}</td>
                <td className="py-2 pr-4 text-right">{formatInr(s.collectedBank)}</td>
                <td className="py-2 text-right font-medium">{formatInr(s.collected)}</td>
              </tr>
              <tr>
                <td className="py-2 pr-4">Other income</td>
                <td className="py-2 pr-4 text-right">{formatInr(s.otherIncomeCash)}</td>
                <td className="py-2 pr-4 text-right">{formatInr(s.otherIncomeBank)}</td>
                <td className="py-2 text-right font-medium">{formatInr(s.otherIncome)}</td>
              </tr>
              <tr>
                <td className="py-2 pr-4">Expenses</td>
                <td className="py-2 pr-4 text-right">{formatInr(s.expensesCash)}</td>
                <td className="py-2 pr-4 text-right">{formatInr(s.expensesBank)}</td>
                <td className="py-2 text-right font-medium">{formatInr(s.expenses)}</td>
              </tr>
              <tr className="font-semibold">
                <td className="py-2 pr-4">Closing balance</td>
                <td className="py-2 pr-4 text-right">{formatInr(s.closingCash)}</td>
                <td className="py-2 pr-4 text-right">{formatInr(s.closingBank)}</td>
                <td className="py-2 text-right">{formatInr(s.closingBalance)}</td>
              </tr>
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* 2. Expenses by Category */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle>Expenses by Category</CardTitle>
          <CsvLink type="expenses" mode={report.mode} value={report.value} />
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {report.expensesByCategory.length === 0 ? (
            <p className="text-sm text-muted-foreground">No expenses in this period.</p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border text-xs text-muted-foreground">
                <tr>
                  <th className="py-2 pr-4">Category</th>
                  <th className="py-2 pr-4 text-right">Cash</th>
                  <th className="py-2 pr-4 text-right">Bank</th>
                  <th className="py-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {report.expensesByCategory.map((e) => (
                  <tr key={e.categoryId}>
                    <td className="py-2 pr-4">{e.categoryName}</td>
                    <td className="py-2 pr-4 text-right">{formatInr(e.cash)}</td>
                    <td className="py-2 pr-4 text-right">{formatInr(e.bank)}</td>
                    <td className="py-2 text-right font-medium">{formatInr(e.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      {/* 3. Maintenance Collection */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle>Maintenance Collection</CardTitle>
          <CsvLink type="collections" mode={report.mode} value={report.value} />
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {report.collections.length === 0 ? (
            <p className="text-sm text-muted-foreground">No maintenance payments in this period.</p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border text-xs text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3">Receipt</th>
                  <th className="py-2 pr-3">Flat</th>
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Method</th>
                  <th className="py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {report.collections.map((c, idx) => (
                  <tr key={`${c.receiptNo}-${idx}`}>
                    <td className="py-2 pr-3">{c.receiptNo}</td>
                    <td className="py-2 pr-3">{c.flatNumber}</td>
                    <td className="py-2 pr-3">{c.paidOn}</td>
                    <td className="py-2 pr-3">
                      {c.method}
                      {c.entryKind === "reversal" ? " (reversal)" : ""}
                    </td>
                    <td className="py-2 text-right font-medium">{formatInr(c.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      {/* 4. Pending Dues (flat-wise with age) */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle>Pending Dues (Flat-wise)</CardTitle>
          <CsvLink type="pending" mode={report.mode} value={report.value} />
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {report.pendingDues.length === 0 ? (
            <p className="text-sm text-muted-foreground">No pending dues.</p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border text-xs text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3">Flat</th>
                  <th className="py-2 pr-3">Oldest due date</th>
                  <th className="py-2 pr-3 text-right">Age (days)</th>
                  <th className="py-2 text-right">Pending</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {report.pendingDues.map((d) => (
                  <tr key={d.flatId}>
                    <td className="py-2 pr-3 font-medium">{d.flatNumber}</td>
                    <td className="py-2 pr-3">{d.oldestDueDate}</td>
                    <td className="py-2 pr-3 text-right">{d.ageDays}</td>
                    <td className="py-2 text-right font-semibold">{formatInr(d.pending)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      {/* 5. Other Income */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle>Other Income</CardTitle>
          <CsvLink type="other-income" mode={report.mode} value={report.value} />
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {report.otherIncomeRows.length === 0 ? (
            <p className="text-sm text-muted-foreground">No other income in this period.</p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border text-xs text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3">Title</th>
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Method</th>
                  <th className="py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {report.otherIncomeRows.map((o) => (
                  <tr key={o.id}>
                    <td className="py-2 pr-3">
                      {o.title}
                      {o.entryKind === "reversal" ? " (reversal)" : ""}
                    </td>
                    <td className="py-2 pr-3">{o.receivedOn}</td>
                    <td className="py-2 pr-3">{o.method}</td>
                    <td className="py-2 text-right font-medium">{formatInr(o.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
