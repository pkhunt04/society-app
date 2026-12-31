import { Suspense } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MonthSelector } from "@/features/dashboard/month-selector";
import { getSocietyMonthTotals } from "@/features/dashboard/queries";
import { normalizeMonthParam } from "@/features/expenses/validation";
import { requireMemberAccess } from "@/lib/auth/session";
import { formatInr, sumMoneyStrings } from "@/lib/money";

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

function SummaryRow({
  label,
  total,
  cash,
  bank,
  strong = false,
}: {
  label: string;
  total: string;
  cash: string;
  bank: string;
  strong?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <div>
        <p className={strong ? "font-semibold" : "font-medium"}>{label}</p>
        <p className="text-xs text-muted-foreground">
          Cash {formatInr(cash)} · Bank {formatInr(bank)}
        </p>
      </div>
      <p className={strong ? "text-base font-semibold" : "font-medium"}>
        {formatInr(total)}
      </p>
    </div>
  );
}

async function MemberSummaryContent({ searchParams }: Props) {
  await requireMemberAccess();
  const params = await searchParams;
  const selectedMonth =
    normalizeMonthParam(params.month ?? "") ?? getCurrentMonthKolkata();

  const totals = await getSocietyMonthTotals(selectedMonth);
  if (!totals) {
    return (
      <div className="mx-auto max-w-2xl rounded-md border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
        Could not load monthly summary. Please try again later.
      </div>
    );
  }

  const totalIncomeCash = sumMoneyStrings([
    totals.collectedCash,
    totals.otherIncomeCash,
  ]);
  const totalIncomeBank = sumMoneyStrings([
    totals.collectedBank,
    totals.otherIncomeBank,
  ]);
  const totalIncome = sumMoneyStrings([totals.collected, totals.otherIncome]);

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Monthly Summary
          </h1>
          <p className="text-sm text-muted-foreground">
            Society totals only for {selectedMonth}.
          </p>
        </div>
        <MonthSelector
          basePath="/member/summary"
          selectedMonth={selectedMonth}
        />
      </div>

      {!totals.settingsConfigured ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Opening balances have not been configured yet.
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>{totals.societyName}</CardTitle>
          </CardHeader>
          <CardContent className="divide-y divide-border text-sm">
            <SummaryRow
              label="Opening balance"
              total={totals.openingBalance}
              cash={totals.openingCash}
              bank={totals.openingBank}
            />
            <SummaryRow
              label="Income (maintenance + other)"
              total={totalIncome}
              cash={totalIncomeCash}
              bank={totalIncomeBank}
            />
            <SummaryRow
              label="Expenses"
              total={totals.expenses}
              cash={totals.expensesCash}
              bank={totals.expensesBank}
            />
            <SummaryRow
              label="Closing balance"
              total={totals.closingBalance}
              cash={totals.closingCash}
              bank={totals.closingBank}
              strong
            />
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export default function MemberSummaryPage({ searchParams }: Props) {
  return (
    <Suspense
      fallback={<p className="text-sm text-muted-foreground">Loading...</p>}
    >
      <MemberSummaryContent searchParams={searchParams} />
    </Suspense>
  );
}
