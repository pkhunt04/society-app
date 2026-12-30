"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useMemo, useState, useTransition } from "react";
import { CalendarPlus, PlusCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
  addArrearsAction,
  generateMonthlyChargesAction,
  type BillingActionResult,
} from "@/features/billing/actions";
import type { MonthSummaryRow } from "@/features/billing/queries";
import { formatInr, sumMoneyStrings } from "@/lib/money";

const initialState: BillingActionResult = { ok: false };

const selectClassName =
  "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

function StatusBadge({ status }: { status: MonthSummaryRow["status"] }) {
  if (status === "paid") return <Badge>Paid</Badge>;
  if (status === "partially_paid") return <Badge variant="secondary">Partially paid</Badge>;
  if (status === "unpaid") return <Badge variant="destructive">Unpaid</Badge>;
  return <Badge variant="outline">No charge</Badge>;
}

export function ChargesClient({
  selectedMonth,
  dueDay,
  summary,
  activeFlats,
}: {
  selectedMonth: string;
  dueDay: number | null;
  summary: MonthSummaryRow[];
  activeFlats: Array<{ id: string; flatNumber: string; monthlyAmount: string }>;
}) {
  const router = useRouter();
  const [previewOpen, setPreviewOpen] = useState(false);
  const [arrearsOpen, setArrearsOpen] = useState(false);
  const [generateFeedback, setGenerateFeedback] =
    useState<BillingActionResult>(initialState);
  const [isGenerating, startGenerateTransition] = useTransition();

  const [arrearsState, arrearsFormAction, isAddingArrears] = useActionState(
    async (prev: BillingActionResult, formData: FormData) => {
      const result = await addArrearsAction(prev, formData);
      if (result.ok) {
        setArrearsOpen(false);
        setGenerateFeedback(result);
      }
      return result;
    },
    initialState,
  );

  const previewRows = useMemo(() => {
    const hasChargeIds = new Set(
      summary.filter((r) => r.status !== "no_charge").map((r) => r.flatId),
    );
    const toCreate = activeFlats.filter((f) => !hasChargeIds.has(f.id));
    const skippedCount = activeFlats.length - toCreate.length;
    const total = sumMoneyStrings(toCreate.map((f) => f.monthlyAmount));
    return { toCreate, skippedCount, total };
  }, [activeFlats, summary]);

  function handleConfirmGenerate() {
    startGenerateTransition(async () => {
      const result = await generateMonthlyChargesAction({ month: selectedMonth });
      setGenerateFeedback(result);
      if (result.ok) {
        setPreviewOpen(false);
      }
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Charges</h1>
          <p className="text-sm text-muted-foreground">
            Month view of due, paid, pending, advance, and status for active
            flats.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setArrearsOpen(true)}
            disabled={activeFlats.length === 0}
          >
            <PlusCircle className="mr-2 size-4" />
            Add old arrears
          </Button>
          <Button
            type="button"
            onClick={() => {
              setGenerateFeedback(initialState);
              setPreviewOpen(true);
            }}
            disabled={activeFlats.length === 0 || dueDay === null}
          >
            <CalendarPlus className="mr-2 size-4" />
            Generate charges
          </Button>
        </div>
      </div>

      {dueDay === null ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          Set the monthly due day in{" "}
          <Link href="/admin/settings" className="underline">
            Settings
          </Link>{" "}
          before generating charges.
        </p>
      ) : null}

      {generateFeedback.ok && generateFeedback.message ? (
        <p
          role="status"
          className="rounded-md border border-border bg-muted px-3 py-2 text-sm text-foreground"
        >
          {generateFeedback.message}
        </p>
      ) : null}

      {!generateFeedback.ok && generateFeedback.error ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {generateFeedback.error}
        </p>
      ) : null}

      <div className="flex flex-col gap-2 sm:w-56">
        <Label htmlFor="month-picker">Month</Label>
        <Input
          id="month-picker"
          type="month"
          value={selectedMonth}
          onChange={(e) => {
            if (e.target.value) {
              router.push(`/admin/charges?month=${e.target.value}`);
            }
          }}
        />
      </div>

      {summary.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No active flats yet. Add flats in{" "}
            <Link href="/admin/flats" className="underline">
              Flats
            </Link>{" "}
            first.
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Mobile cards */}
          <div className="grid gap-3 md:hidden">
            {summary.map((row) => (
              <Card key={row.flatId}>
                <CardContent className="space-y-3 pt-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold">Flat {row.flatNumber}</p>
                    <StatusBadge status={row.status} />
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-sm">
                    <div>
                      <p className="text-xs text-muted-foreground">Due</p>
                      <p>{formatInr(row.due)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Paid</p>
                      <p>{formatInr(row.paid)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Pending</p>
                      <p className="font-medium">{formatInr(row.pending)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Advance</p>
                      <p>{formatInr(row.advance)}</p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          {/* Desktop table */}
          <div className="hidden overflow-x-auto rounded-lg border border-border bg-card md:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border bg-muted/50 text-xs font-medium text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Flat</th>
                  <th className="px-4 py-3">Due</th>
                  <th className="px-4 py-3">Paid</th>
                  <th className="px-4 py-3">Pending</th>
                  <th className="px-4 py-3">Advance</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {summary.map((row) => (
                  <tr key={row.flatId}>
                    <td className="px-4 py-3 font-medium">{row.flatNumber}</td>
                    <td className="px-4 py-3">{formatInr(row.due)}</td>
                    <td className="px-4 py-3">{formatInr(row.paid)}</td>
                    <td className="px-4 py-3 font-medium">
                      {formatInr(row.pending)}
                    </td>
                    <td className="px-4 py-3">{formatInr(row.advance)}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status={row.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Generate charges preview & confirm dialog */}
      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Preview charges for {selectedMonth}</DialogTitle>
            <DialogDescription>
              {dueDay !== null
                ? `Due date: ${selectedMonth}-${String(dueDay).padStart(2, "0")}. Existing charges will be skipped safely.`
                : "Set due day in Settings first."}
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-64 space-y-2 overflow-y-auto rounded-md border border-border p-3 text-sm">
            {previewRows.toCreate.length === 0 ? (
              <p className="text-muted-foreground">
                All active flats already have a monthly charge for{" "}
                {selectedMonth}.
              </p>
            ) : (
              previewRows.toCreate.map((flat) => (
                <div
                  key={flat.id}
                  className="flex items-center justify-between"
                >
                  <span>Flat {flat.flatNumber}</span>
                  <span className="font-medium">
                    {formatInr(flat.monthlyAmount)}
                  </span>
                </div>
              ))
            )}
          </div>

          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">
              New: {previewRows.toCreate.length} · Already generated:{" "}
              {previewRows.skippedCount}
            </span>
            <span className="font-semibold">
              Total: {formatInr(previewRows.total)}
            </span>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setPreviewOpen(false)}
              disabled={isGenerating}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleConfirmGenerate}
              disabled={isGenerating || previewRows.toCreate.length === 0}
            >
              {isGenerating ? "Generating..." : "Confirm & generate"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add old arrears dialog */}
      <Dialog open={arrearsOpen} onOpenChange={setArrearsOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add old arrears</DialogTitle>
            <DialogDescription>
              Record old unpaid dues from the paper register. Existing advance
              will apply automatically.
            </DialogDescription>
          </DialogHeader>

          <form action={arrearsFormAction} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="arrears-flat">Flat</Label>
              <select
                id="arrears-flat"
                name="flatId"
                defaultValue=""
                required
                className={selectClassName}
                disabled={isAddingArrears}
              >
                <option value="" disabled>
                  Select flat...
                </option>
                {activeFlats.map((flat) => (
                  <option key={flat.id} value={flat.id}>
                    Flat {flat.flatNumber}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="arrears-amount">Amount (INR)</Label>
              <Input
                id="arrears-amount"
                name="amount"
                type="text"
                inputMode="decimal"
                defaultValue=""
                required
                disabled={isAddingArrears}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="arrears-date">As-of date</Label>
              <Input
                id="arrears-date"
                name="asOfDate"
                type="date"
                required
                disabled={isAddingArrears}
              />
            </div>

            {!arrearsState.ok && arrearsState.error ? (
              <p
                role="alert"
                className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {arrearsState.error}
              </p>
            ) : null}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setArrearsOpen(false)}
                disabled={isAddingArrears}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isAddingArrears}>
                {isAddingArrears ? "Saving..." : "Add arrears"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
