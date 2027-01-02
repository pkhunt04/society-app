"use client";

import Link from "next/link";
import { useActionState, useMemo, useRef, useState, useTransition } from "react";
import { Printer } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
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
  fetchFlatDuesAction,
  recordPaymentAction,
  voidPaymentAction,
  type BillingActionResult,
} from "@/features/billing/actions";
import type { PaymentHistoryItem } from "@/features/billing/queries";
import { PAYMENT_METHOD_LABELS } from "@/features/billing/validation";
import { formatInr, parsePositiveMoney } from "@/lib/money";

const initialState: BillingActionResult = { ok: false };

const selectClassName =
  "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

type DuesPreview = {
  charges: Array<{
    charge_id: string;
    period: string;
    type: "monthly" | "arrears";
    due_date: string;
    amount: string;
    paid: string;
    pending: string;
    status: "unpaid" | "partially_paid";
  }>;
  totalPending: string;
  advanceAmount: string;
};

export function PaymentsClient({
  activeFlats,
  history,
  todayKolkata,
}: {
  activeFlats: Array<{ id: string; flatNumber: string; monthlyAmount: string }>;
  history: PaymentHistoryItem[];
  todayKolkata: string;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [selectedFlatId, setSelectedFlatId] = useState("");
  const [amount, setAmount] = useState("");
  const [paidOn, setPaidOn] = useState(todayKolkata);
  const [method, setMethod] = useState("upi");
  const [referenceNo, setReferenceNo] = useState("");
  const [requestId, setRequestId] = useState("");

  const [dues, setDues] = useState<DuesPreview | null>(null);
  const [isLoadingDues, startDuesTransition] = useTransition();

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [clientError, setClientError] = useState<string | null>(null);

  const [historyFilterFlat, setHistoryFilterFlat] = useState("all");
  const [historyFilterStatus, setHistoryFilterStatus] = useState<
    "all" | "active" | "void"
  >("all");

  const [voidTarget, setVoidTarget] = useState<PaymentHistoryItem | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [voidFeedback, setVoidFeedback] =
    useState<BillingActionResult>(initialState);
  const [isVoiding, startVoidTransition] = useTransition();

  const [recordState, recordFormAction, isRecording] = useActionState(
    async (prev: BillingActionResult, formData: FormData) => {
      const result = await recordPaymentAction(prev, formData);
      setConfirmOpen(false);
      if (result.ok) {
        setAmount("");
        setReferenceNo("");
        setRequestId(crypto.randomUUID());
        if (selectedFlatId) {
          loadDues(selectedFlatId);
        }
      }
      return result;
    },
    initialState,
  );

  function loadDues(flatId: string) {
    if (!flatId) {
      setDues(null);
      return;
    }
    startDuesTransition(async () => {
      const res = await fetchFlatDuesAction(flatId);
      if (res.ok) {
        setDues({
          charges: res.charges,
          totalPending: res.totalPending,
          advanceAmount: res.advanceAmount,
        });
      }
    });
  }

  function handleOpenConfirm() {
    setClientError(null);
    if (!selectedFlatId) {
      setClientError("Select a flat first.");
      return;
    }
    if (!parsePositiveMoney(amount)) {
      setClientError("Payment amount must be greater than 0.");
      return;
    }
    if (!paidOn) {
      setClientError("Enter a valid payment date.");
      return;
    }
    if (!requestId) {
      setRequestId(crypto.randomUUID());
    }
    setConfirmOpen(true);
  }

  function handleConfirmVoid() {
    if (!voidTarget) return;
    startVoidTransition(async () => {
      const res = await voidPaymentAction({
        paymentId: voidTarget.id,
        reason: voidReason,
      });
      setVoidFeedback(res);
      if (res.ok) {
        setVoidTarget(null);
        setVoidReason("");
        if (selectedFlatId) {
          loadDues(selectedFlatId);
        }
      }
    });
  }

  const filteredHistory = useMemo(() => {
    return history.filter((item) => {
      if (historyFilterFlat !== "all" && item.flatId !== historyFilterFlat) {
        return false;
      }
      if (historyFilterStatus !== "all" && item.status !== historyFilterStatus) {
        return false;
      }
      return true;
    });
  }, [history, historyFilterFlat, historyFilterStatus]);

  const selectedFlatLabel =
    activeFlats.find((f) => f.id === selectedFlatId)?.flatNumber ?? "";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Payments</h1>
        <p className="text-sm text-muted-foreground">
          Payments settle the oldest due first; any extra is kept as advance.
        </p>
      </div>

      {/* Record payment form */}
      <Card>
        <CardHeader>
          <CardTitle>Record payment</CardTitle>
          <CardDescription>
            Choose a flat to inspect its open dues, then confirm the payment.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form ref={formRef} action={recordFormAction} className="space-y-4">
            <input type="hidden" name="requestId" value={requestId} />

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="pay-flat">Flat</Label>
                <select
                  id="pay-flat"
                  name="flatId"
                  value={selectedFlatId}
                  onChange={(e) => {
                    setSelectedFlatId(e.target.value);
                    loadDues(e.target.value);
                  }}
                  required
                  className={selectClassName}
                  disabled={isRecording}
                >
                  <option value="">Select flat...</option>
                  {activeFlats.map((flat) => (
                    <option key={flat.id} value={flat.id}>
                      Flat {flat.flatNumber}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="pay-amount">Amount (INR)</Label>
                <Input
                  id="pay-amount"
                  name="amount"
                  type="text"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  required
                  disabled={isRecording}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="pay-date">Payment date</Label>
                <Input
                  id="pay-date"
                  name="paidOn"
                  type="date"
                  value={paidOn}
                  onChange={(e) => setPaidOn(e.target.value)}
                  required
                  disabled={isRecording}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="pay-method">Method</Label>
                <select
                  id="pay-method"
                  name="method"
                  value={method}
                  onChange={(e) => setMethod(e.target.value)}
                  required
                  className={selectClassName}
                  disabled={isRecording}
                >
                  <option value="cash">Cash</option>
                  <option value="upi">UPI</option>
                  <option value="bank_transfer">Bank transfer</option>
                  <option value="cheque">Cheque</option>
                </select>
              </div>

              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="pay-ref">Reference no. (optional)</Label>
                <Input
                  id="pay-ref"
                  name="referenceNo"
                  type="text"
                  value={referenceNo}
                  onChange={(e) => setReferenceNo(e.target.value)}
                  disabled={isRecording}
                />
              </div>
            </div>

            {/* Live dues preview */}
            {selectedFlatId ? (
              <div className="rounded-md border border-border bg-muted/40 p-3 text-sm">
                {isLoadingDues ? (
                  <p className="text-muted-foreground">Loading dues...</p>
                ) : dues ? (
                  <div className="space-y-2">
                    <div className="flex flex-wrap justify-between gap-2 font-medium">
                      <span>Total pending: {formatInr(dues.totalPending)}</span>
                      <span>Available advance: {formatInr(dues.advanceAmount)}</span>
                    </div>
                    {dues.charges.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        No open dues. Any payment will be stored as advance.
                      </p>
                    ) : (
                      <div className="divide-y divide-border text-xs">
                        {dues.charges.map((c) => (
                          <div
                            key={c.charge_id}
                            className="flex items-center justify-between py-1.5"
                          >
                            <span>
                              {c.period.slice(0, 7)} ({c.type}) — due {c.due_date}
                            </span>
                            <span className="font-medium">
                              Pending {formatInr(c.pending)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            ) : null}

            {clientError ? (
              <p
                role="alert"
                className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {clientError}
              </p>
            ) : null}

            {recordState.ok && recordState.message ? (
              <p
                role="status"
                className="rounded-md border border-border bg-muted px-3 py-2 text-sm text-foreground"
              >
                {recordState.message}{" "}
                {recordState.paymentId ? (
                  <Link
                    href={`/admin/payments/${recordState.paymentId}/receipt`}
                    className="underline"
                  >
                    View receipt
                  </Link>
                ) : null}
              </p>
            ) : null}

            {!recordState.ok && recordState.error ? (
              <p
                role="alert"
                className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {recordState.error}
              </p>
            ) : null}

            <Button
              type="button"
              onClick={handleOpenConfirm}
              disabled={isRecording}
            >
              Review & confirm payment
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Payment history */}
      <Card>
        <CardHeader>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Payment history</CardTitle>
              <CardDescription>
                Payments are never deleted. Void them with a reason instead.
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              <select
                aria-label="Filter by flat"
                value={historyFilterFlat}
                onChange={(e) => setHistoryFilterFlat(e.target.value)}
                className="h-9 rounded-md border border-input bg-transparent px-2 text-sm"
              >
                <option value="all">All flats</option>
                {activeFlats.map((flat) => (
                  <option key={flat.id} value={flat.id}>
                    Flat {flat.flatNumber}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter by status"
                value={historyFilterStatus}
                onChange={(e) =>
                  setHistoryFilterStatus(
                    e.target.value as "all" | "active" | "void",
                  )
                }
                className="h-9 rounded-md border border-input bg-transparent px-2 text-sm"
              >
                <option value="all">All statuses</option>
                <option value="active">Active</option>
                <option value="void">Void</option>
              </select>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {voidFeedback.ok && voidFeedback.message ? (
            <p
              role="status"
              className="rounded-md border border-border bg-muted px-3 py-2 text-sm text-foreground"
            >
              {voidFeedback.message}
            </p>
          ) : null}
          {!voidFeedback.ok && voidFeedback.error ? (
            <p
              role="alert"
              className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {voidFeedback.error}
            </p>
          ) : null}

          {filteredHistory.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No payments recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-border">
              {filteredHistory.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">
                        {item.receiptNo} · Flat {item.flatNumber}
                      </span>
                      <Badge
                        variant={item.status === "void" ? "secondary" : "default"}
                      >
                        {item.status === "void" ? "Void" : "Active"}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {item.paidOn} · {PAYMENT_METHOD_LABELS[item.method]}
                      {item.referenceNo ? ` · Ref: ${item.referenceNo}` : ""}
                    </p>
                    {item.status === "void" && item.voidReason ? (
                      <p className="text-xs text-destructive">
                        Void reason: {item.voidReason}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="mr-2 font-semibold">
                      {formatInr(item.amount)}
                    </span>
                    <Link
                      href={`/admin/payments/${item.id}/receipt`}
                      className={buttonVariants({ variant: "outline", size: "sm" })}
                    >
                      <Printer className="mr-1.5 size-3.5" />
                      Receipt
                    </Link>
                    {item.status === "active" ? (
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        onClick={() => {
                          setVoidTarget(item);
                          setVoidReason("");
                          setVoidFeedback(initialState);
                        }}
                      >
                        Void
                      </Button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Confirm payment dialog */}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm payment</DialogTitle>
            <DialogDescription>
              Record {formatInr(amount || "0")} for Flat {selectedFlatLabel} on{" "}
              {paidOn} ({PAYMENT_METHOD_LABELS[method as keyof typeof PAYMENT_METHOD_LABELS] ?? method})?
              Allocations settle the oldest due first.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmOpen(false)}
              disabled={isRecording}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={isRecording}
              onClick={() => {
                formRef.current?.requestSubmit();
              }}
            >
              {isRecording ? "Saving..." : "Confirm payment"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Void payment dialog */}
      <Dialog
        open={Boolean(voidTarget)}
        onOpenChange={(open) => {
          if (!open) setVoidTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Void payment {voidTarget?.receiptNo}?</DialogTitle>
            <DialogDescription>
              Allocations will be reversed and any remaining advance on Flat{" "}
              {voidTarget?.flatNumber} will be re-applied oldest-due-first.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2">
            <Label htmlFor="void-reason">Reason (required)</Label>
            <Input
              id="void-reason"
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              required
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
