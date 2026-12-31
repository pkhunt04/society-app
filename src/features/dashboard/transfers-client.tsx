"use client";

import { useActionState, useState, useTransition } from "react";
import { ArrowLeftRight, Plus } from "lucide-react";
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
  createTransferAction,
  voidTransferAction,
  type TransferActionResult,
} from "@/features/dashboard/actions";
import { MonthSelector } from "@/features/dashboard/month-selector";
import type {
  SocietyMonthTotals,
  TransferItem,
} from "@/features/dashboard/queries";
import { formatInr } from "@/lib/money";

const initialState: TransferActionResult = { ok: false };

const selectClassName =
  "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

export function TransfersClient({
  selectedMonth,
  todayKolkata,
  totals,
  transfers,
}: {
  selectedMonth: string;
  todayKolkata: string;
  totals: SocietyMonthTotals | null;
  transfers: TransferItem[];
}) {
  const [addOpen, setAddOpen] = useState(false);
  const [voidTarget, setVoidTarget] = useState<TransferItem | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [notice, setNotice] = useState<TransferActionResult>(initialState);
  const [isVoiding, startVoidTransition] = useTransition();

  const [addState, addFormAction, isAdding] = useActionState(
    async (prev: TransferActionResult, formData: FormData) => {
      const res = await createTransferAction(prev, formData);
      if (res.ok) {
        setAddOpen(false);
        setNotice(res);
      }
      return res;
    },
    initialState,
  );

  function handleConfirmVoid() {
    if (!voidTarget) return;
    startVoidTransition(async () => {
      const res = await voidTransferAction({
        transferId: voidTarget.id,
        reason: voidReason,
      });
      setNotice(res);
      if (res.ok) {
        setVoidTarget(null);
        setVoidReason("");
      }
    });
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Cash & Bank Transfers
          </h1>
          <p className="text-sm text-muted-foreground">
            Move money between cash and bank. Transfers never change the total
            balance.
          </p>
        </div>

        <Button type="button" onClick={() => setAddOpen(true)}>
          <Plus className="mr-2 size-4" />
          Add transfer
        </Button>
      </div>

      {totals ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Card>
            <CardContent className="pt-4">
              <p className="text-xs text-muted-foreground">Available cash</p>
              <p className="text-lg font-semibold">
                {formatInr(totals.availableCash)}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <p className="text-xs text-muted-foreground">Available bank</p>
              <p className="text-lg font-semibold">
                {formatInr(totals.availableBank)}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <p className="text-xs text-muted-foreground">Total balance</p>
              <p className="text-lg font-semibold">
                {formatInr(totals.availableBalance)}
              </p>
            </CardContent>
          </Card>
        </div>
      ) : null}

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

      <MonthSelector
        basePath="/admin/transfers"
        selectedMonth={selectedMonth}
      />

      {transfers.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No transfers recorded in {selectedMonth}.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {transfers.map((item) => (
            <Card key={item.id}>
              <CardContent className="flex flex-col gap-3 pt-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <ArrowLeftRight className="size-4 text-muted-foreground" />
                    <span className="font-semibold">
                      {item.direction === "cash_to_bank"
                        ? "Cash → Bank"
                        : "Bank → Cash"}
                    </span>
                    {item.status === "void" ? (
                      <Badge variant="secondary">Void</Badge>
                    ) : null}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {item.transferDate}
                    {item.note ? ` · ${item.note}` : ""}
                  </p>
                  {item.status === "void" && item.voidReason ? (
                    <p className="text-xs text-destructive">
                      Void reason: {item.voidReason}
                    </p>
                  ) : null}
                </div>

                <div className="flex items-center gap-3">
                  <span
                    className={`font-semibold ${
                      item.status === "void"
                        ? "text-muted-foreground line-through"
                        : ""
                    }`}
                  >
                    {formatInr(item.amount)}
                  </span>
                  {item.status === "active" ? (
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      onClick={() => {
                        setVoidTarget(item);
                        setVoidReason("");
                      }}
                    >
                      Void
                    </Button>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Add transfer dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record transfer</DialogTitle>
            <DialogDescription>
              Moves funds between Cash and Bank without changing total balance.
            </DialogDescription>
          </DialogHeader>
          <form action={addFormAction} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="tr-direction">Direction</Label>
              <select
                id="tr-direction"
                name="direction"
                defaultValue="cash_to_bank"
                className={selectClassName}
                disabled={isAdding}
              >
                <option value="cash_to_bank">Cash to Bank (deposit)</option>
                <option value="bank_to_cash">Bank to Cash (withdrawal)</option>
              </select>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="tr-amount">Amount (INR)</Label>
                <Input
                  id="tr-amount"
                  name="amount"
                  type="text"
                  inputMode="decimal"
                  required
                  disabled={isAdding}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tr-date">Date</Label>
                <Input
                  id="tr-date"
                  name="transferDate"
                  type="date"
                  defaultValue={todayKolkata}
                  required
                  disabled={isAdding}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tr-note">Note (optional)</Label>
              <Input id="tr-note" name="note" disabled={isAdding} />
            </div>

            {!addState.ok && addState.error ? (
              <p
                role="alert"
                className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {addState.error}
              </p>
            ) : null}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setAddOpen(false)}
                disabled={isAdding}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isAdding}>
                {isAdding ? "Saving..." : "Save transfer"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Void transfer dialog */}
      <Dialog
        open={Boolean(voidTarget)}
        onOpenChange={(open) => {
          if (!open) setVoidTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Void transfer?</DialogTitle>
            <DialogDescription>
              The transfer will be kept for history and ignored in cash/bank
              balances.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="void-tr-reason">Reason (required)</Label>
            <Input
              id="void-tr-reason"
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              disabled={isVoiding}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setVoidTarget(null)}
              disabled={isVoiding}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={isVoiding || !voidReason.trim()}
              onClick={handleConfirmVoid}
            >
              {isVoiding ? "Voiding..." : "Confirm void"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
