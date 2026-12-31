"use client";

import { useRouter } from "next/navigation";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { MemberReportData } from "@/features/reports/queries";
import type { ReportMode } from "@/features/reports/service";
import { formatInr } from "@/lib/money";

const selectClassName =
  "flex h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

export function MemberReportsClient({
  report,
  fyOptions,
  currentMonth,
}: {
  report: MemberReportData;
  fyOptions: Array<{ value: string; label: string }>;
  currentMonth: string;
}) {
  const router = useRouter();
  const s = report.summary;

  function go(mode: ReportMode, value: string) {
    router.push(`/member/reports?mode=${mode}&value=${encodeURIComponent(value)}`);
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Reports</h1>
          <p className="text-sm text-muted-foreground">
            {report.societyName} · {report.label}
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => window.print()}
          className="print:hidden"
        >
          <Printer className="mr-1.5 size-4" />
          Print / Save PDF
        </Button>
      </div>

      <div className="flex flex-wrap items-end gap-3 print:hidden">
        <div className="flex gap-1.5">
          <Button
            type="button"
            size="sm"
            variant={report.mode === "month" ? "default" : "outline"}
            onClick={() => go("month", report.mode === "month" ? report.value : currentMonth)}
          >
            Month
          </Button>
          <Button
            type="button"
            size="sm"
            variant={report.mode === "fy" ? "default" : "outline"}
            onClick={() => go("fy", fyOptions[0]?.value ?? currentMonth.slice(0, 4))}
          >
            FY (Apr–Mar)
          </Button>
        </div>

        {report.mode === "month" ? (
          <div className="space-y-1">
            <Label htmlFor="mem-rep-month">Month</Label>
            <Input
              id="mem-rep-month"
              type="month"
              value={report.value}
              onChange={(e) => {
                if (e.target.value) go("month", e.target.value);
              }}
            />
          </div>
        ) : (
          <div className="space-y-1">
            <Label htmlFor="mem-rep-fy">Financial year</Label>
            <select
              id="mem-rep-fy"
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

      <Card>
        <CardHeader>
          <CardTitle>Society Summary</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border text-xs text-muted-foreground">
              <tr>
                <th className="py-2 pr-3">Item</th>
                <th className="py-2 pr-3 text-right">Cash</th>
                <th className="py-2 pr-3 text-right">Bank</th>
                <th className="py-2 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              <tr>
                <td className="py-2 pr-3">Opening</td>
                <td className="py-2 pr-3 text-right">{formatInr(s.openingCash)}</td>
                <td className="py-2 pr-3 text-right">{formatInr(s.openingBank)}</td>
                <td className="py-2 text-right font-medium">{formatInr(s.openingBalance)}</td>
              </tr>
              <tr>
                <td className="py-2 pr-3">Income</td>
                <td className="py-2 pr-3 text-right">{formatInr(s.incomeCash)}</td>
                <td className="py-2 pr-3 text-right">{formatInr(s.incomeBank)}</td>
                <td className="py-2 text-right font-medium">{formatInr(s.income)}</td>
              </tr>
              <tr>
                <td className="py-2 pr-3">Expenses</td>
                <td className="py-2 pr-3 text-right">{formatInr(s.expensesCash)}</td>
                <td className="py-2 pr-3 text-right">{formatInr(s.expensesBank)}</td>
                <td className="py-2 text-right font-medium">{formatInr(s.expenses)}</td>
              </tr>
              <tr className="font-semibold">
                <td className="py-2 pr-3">Closing</td>
                <td className="py-2 pr-3 text-right">{formatInr(s.closingCash)}</td>
                <td className="py-2 pr-3 text-right">{formatInr(s.closingBank)}</td>
                <td className="py-2 text-right">{formatInr(s.closingBalance)}</td>
              </tr>
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Expenses by Category</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {report.expensesByCategory.length === 0 ? (
            <p className="text-sm text-muted-foreground">No expenses in this period.</p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border text-xs text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3">Category</th>
                  <th className="py-2 pr-3 text-right">Cash</th>
                  <th className="py-2 pr-3 text-right">Bank</th>
                  <th className="py-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {report.expensesByCategory.map((e) => (
                  <tr key={e.categoryId}>
                    <td className="py-2 pr-3">{e.categoryName}</td>
                    <td className="py-2 pr-3 text-right">{formatInr(e.cash)}</td>
                    <td className="py-2 pr-3 text-right">{formatInr(e.bank)}</td>
                    <td className="py-2 text-right font-medium">{formatInr(e.total)}</td>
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
