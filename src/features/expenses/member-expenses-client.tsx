"use client";

import { useRouter } from "next/navigation";
import { FileText } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatInr } from "@/lib/money";

export function MemberExpensesClient({
  selectedMonth,
  total,
  items,
}: {
  selectedMonth: string;
  total: string;
  items: Array<{
    id: string;
    title: string;
    categoryName: string;
    amount: string;
    expenseDate: string;
    description: string | null;
    hasBill: boolean;
  }>;
}) {
  const router = useRouter();

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Society Expenses
        </h1>
        <p className="text-sm text-muted-foreground">
          Total for {selectedMonth}:{" "}
          <strong className="text-foreground">{formatInr(total)}</strong>
        </p>
      </div>

      <div className="space-y-1 sm:w-48">
        <Label htmlFor="member-exp-month">Month</Label>
        <Input
          id="member-exp-month"
          type="month"
          value={selectedMonth}
          onChange={(e) => {
            if (e.target.value) {
              router.push(`/member/expenses?month=${e.target.value}`);
            }
          }}
        />
      </div>

      {items.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No expenses recorded for {selectedMonth}.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <Card key={item.id}>
              <CardContent className="flex flex-col gap-2 pt-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{item.title}</span>
                    <Badge variant="outline">{item.categoryName}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {item.expenseDate}
                  </p>
                  {item.description ? (
                    <p className="text-sm text-muted-foreground">
                      {item.description}
                    </p>
                  ) : null}
                </div>

                <div className="flex items-center justify-between gap-3 sm:flex-col sm:items-end">
                  <span className="font-semibold">{formatInr(item.amount)}</span>
                  {item.hasBill ? (
                    <a
                      href={`/api/expenses/bill?expenseId=${item.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-8 items-center rounded-md border border-input px-2.5 text-xs font-medium hover:bg-muted"
                    >
                      <FileText className="mr-1 size-3.5" />
                      View bill
                    </a>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
