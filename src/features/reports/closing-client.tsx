"use client";

import { useActionState, useState, useTransition } from "react";
import { Lock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  closeMonthAction,
  reverseClosedEntryAction,
  type ClosingActionResult,
} from "@/features/reports/actions";
import type {
  AdminReportData,
  ReversalCandidate,
} from "@/features/reports/queries";
import { formatInr } from "@/lib/money";

const initialState: ClosingActionResult = { ok: false };

const selectClassName =
  "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

export function ClosingClient({
  openingMonth,
  nextClosableMonth,
  reviewTotals,
  closedMonths,
  reversalCandidates,
  todayKolkata,
}: {
  openingMonth: string | null;
  nextClosableMonth: string | null;
  reviewTotals: AdminReportData["summary"] | null;
  closedMonths: Array<{
    month: string;
    closedAt: string;
    collected: string;
    expenses: string;
    closingBalance: string;
  }>;
  reversalCandidates: ReversalCandidate[];
  todayKolkata: string;
}) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [notice, setNotice] = useState<ClosingActionResult>(initialState);
  const [isClosing, startCloseTransition] = useTransition();

  const [revState, revFormAction, isReversing] = useActionState(
    async (prev: ClosingActionResult, formData: FormData) => {
      const res = await reverseClosedEntryAction(prev, formData);
      if (res.ok) setNotice(res);
      return res;
    },
    initialState,
  );

  function handleConfirmClose() {
    if (!nextClosableMonth) return;
    startCloseTransition(async () => {
      const res = await closeMonthAction({ month: nextClosableMonth });
      setNotice(res);
      setConfirmOpen(false);
    });
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Month Closing</h1>
        <p className="text-sm text-muted-foreground">
          Close ended months in order to lock their figures permanently. Closed
          months cannot be reopened from the app.
        </p>
      </div>

      {notice.ok && notice.message ? (
        <p
          role="status"
          className="rounded-md border border-border bg-muted px-3 py-2 text-sm text-foreground"
        >
          {notice.message}
        </p>
      ) : null}
      {!notice.ok && notice.error ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {notice.error}
        </p>
      ) : null}

      {/* Review & close next month */}
      <Card>
        <CardHeader>
          <CardTitle>
            {nextClosableMonth
              ? `Review ${nextClosableMonth} before closing`
              : "No month ready to close"}
          </CardTitle>
          <CardDescription>
            {!openingMonth
              ? "Configure Society Settings first."
              : nextClosableMonth
                ? "Verify these numbers match your records before locking this month."
                : "All ended months have been closed, or the current month has not ended yet."}
          </CardDescription>
        </CardHeader>
        {nextClosableMonth && reviewTotals ? (
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
              <div>
                <p className="text-xs text-muted-foreground">Opening balance</p>
                <p className="font-medium">{formatInr(reviewTotals.openingBalance)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Collected</p>
                <p className="font-medium">{formatInr(reviewTotals.collected)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Other income</p>
                <p className="font-medium">{formatInr(reviewTotals.otherIncome)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Expenses</p>
                <p className="font-medium">{formatInr(reviewTotals.expenses)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Closing cash</p>
                <p className="font-medium">{formatInr(reviewTotals.closingCash)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Closing bank</p>
                <p className="font-medium">{formatInr(reviewTotals.closingBank)}</p>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-border pt-4">
              <div>
                <p className="text-xs text-muted-foreground">Closing total</p>
                <p className="text-lg font-semibold">
                  {formatInr(reviewTotals.closingBalance)}
                </p>
              </div>
              <Button type="button" onClick={() => setConfirmOpen(true)}>
                <Lock className="mr-2 size-4" />
                Close {nextClosableMonth}
              </Button>
            </div>
          </CardContent>
        ) : null}
      </Card>

      {/* Record linked reversal */}
      <Card>
        <CardHeader>
          <CardTitle>Correct a closed month (linked reversal)</CardTitle>
          <CardDescription>
            Creates a linked reversal entry dated in an open month. The closed
            month snapshot never changes.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {reversalCandidates.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No active closed-month entries available to reverse.
            </p>
          ) : (
            <form action={revFormAction} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="rev-target">Closed-month entry</Label>
                <select
                  id="rev-target"
                  name="target"
                  defaultValue=""
                  required
                  className={selectClassName}
                  disabled={isReversing}
                >
                  <option value="" disabled>
                    Select entry...
                  </option>
                  {reversalCandidates.map((item) => (
                    <option
                      key={`${item.tableName}:${item.id}`}
                      value={`${item.tableName}:${item.id}`}
                    >
                      {item.date} — {item.label} ({formatInr(item.amount)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="rev-date">Reversal date (open month)</Label>
                  <Input
                    id="rev-date"
                    name="reversalDate"
                    type="date"
                    defaultValue={todayKolkata}
                    required
                    disabled={isReversing}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="rev-reason">Reason (required)</Label>
                  <Input
                    id="rev-reason"
                    name="reason"
                    required
                    disabled={isReversing}
                  />
                </div>
              </div>

              {!revState.ok && revState.error ? (
                <p
                  role="alert"
                  className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                >
                  {revState.error}
                </p>
              ) : null}

              <Button type="submit" variant="outline" disabled={isReversing}>
                {isReversing ? "Recording..." : "Record linked reversal"}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>

      {/* Closed months list */}
      <Card>
        <CardHeader>
          <CardTitle>Closed months</CardTitle>
        </CardHeader>
        <CardContent>
          {closedMonths.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No months closed yet.
            </p>
          ) : (
            <div className="divide-y divide-border text-sm">
              {closedMonths.map((item) => (
                <div
                  key={item.month}
                  className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">{item.month}</span>
                    <Badge variant="secondary">Closed</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Collected {formatInr(item.collected)} · Expenses{" "}
                    {formatInr(item.expenses)} · Closing{" "}
                    <strong className="text-foreground">
                      {formatInr(item.closingBalance)}
                    </strong>
                  </p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Close {nextClosableMonth} permanently?</DialogTitle>
            <DialogDescription>
              After closing, no changes dated in {nextClosableMonth} will be
              allowed. There is no reopen option in the app.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmOpen(false)}
              disabled={isClosing}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleConfirmClose}
              disabled={isClosing}
            >
              {isClosing ? "Closing..." : "Confirm close"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
