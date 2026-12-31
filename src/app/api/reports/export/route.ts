import { NextRequest, NextResponse } from "next/server";
import { buildCsv } from "@/features/reports/csv";
import { getAdminReportData } from "@/features/reports/queries";
import { normalizeReportPeriod } from "@/features/reports/service";
import { getAuthContext } from "@/lib/auth/session";

function getCurrentMonthKolkata() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
  }).format(new Date());
}

export async function GET(request: NextRequest) {
  const auth = await getAuthContext();
  if (!auth) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }
  if (auth.role !== "admin" || !auth.isActive || auth.mustChangePassword) {
    return NextResponse.json({ error: "Admin access required." }, { status: 403 });
  }

  const params = request.nextUrl.searchParams;
  const type = params.get("type") ?? "summary";
  const period = normalizeReportPeriod(
    params.get("mode") ?? "month",
    params.get("value") ?? "",
    getCurrentMonthKolkata(),
  );

  const report = await getAdminReportData(period.mode, period.value);
  if (!report) {
    return NextResponse.json({ error: "Could not generate report." }, { status: 500 });
  }

  let csv = "";
  let filename = `society-${type}-${period.mode}-${period.value}.csv`;

  if (type === "collections") {
    csv = buildCsv(
      ["Receipt No", "Flat", "Date", "Method", "Kind", "Amount (INR)", "Reversal Reason"],
      report.collections.map((c) => [
        c.receiptNo,
        c.flatNumber,
        c.paidOn,
        c.method,
        c.entryKind,
        c.amount,
        c.reversalReason ?? "",
      ]),
    );
  } else if (type === "pending") {
    csv = buildCsv(
      ["Flat", "Pending (INR)", "Oldest Due Date", "Age (Days)"],
      report.pendingDues.map((d) => [d.flatNumber, d.pending, d.oldestDueDate, d.ageDays]),
    );
  } else if (type === "expenses") {
    csv = buildCsv(
      ["Category", "Cash (INR)", "Bank (INR)", "Total (INR)"],
      report.expensesByCategory.map((e) => [e.categoryName, e.cash, e.bank, e.total]),
    );
  } else if (type === "other-income") {
    csv = buildCsv(
      ["Title", "Date", "Method", "Reference", "Kind", "Amount (INR)", "Reversal Reason"],
      report.otherIncomeRows.map((o) => [
        o.title,
        o.receivedOn,
        o.method,
        o.referenceNo ?? "",
        o.entryKind,
        o.amount,
        o.reversalReason ?? "",
      ]),
    );
  } else {
    filename = `society-summary-${period.mode}-${period.value}.csv`;
    const s = report.summary;
    csv = buildCsv(
      ["Line Item", "Cash (INR)", "Bank (INR)", "Total (INR)"],
      [
        ["Opening Balance", s.openingCash, s.openingBank, s.openingBalance],
        ["Maintenance Collected", s.collectedCash, s.collectedBank, s.collected],
        ["Other Income", s.otherIncomeCash, s.otherIncomeBank, s.otherIncome],
        ["Expenses", s.expensesCash, s.expensesBank, s.expenses],
        ["Closing Balance", s.closingCash, s.closingBank, s.closingBalance],
      ],
    );
  }

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
