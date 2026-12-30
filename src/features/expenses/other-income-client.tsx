"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition } from "react";
import { History, Pencil, Plus } from "lucide-react";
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
  createOtherIncomeAction,
  updateOtherIncomeAction,
  voidOtherIncomeAction,
  type ExpenseActionResult,
} from "@/features/expenses/actions";
import type { OtherIncomeItem } from "@/features/expenses/queries";
import { MONEY_METHOD_LABELS } from "@/features/expenses/validation";
import { formatInr } from "@/lib/money";

const initialState: ExpenseActionResult = { ok: false };

const selectClassName =
  "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

function Feedback({ state }: { state: ExpenseActionResult }) {
  if (state.ok && state.message) {
    return (
      <p
        role="status"
        className="rounded-md border border-border bg-muted px-3 py-2 text-sm text-foreground"
      >
        {state.message}
      </p>
    );
  }
  if (!state.ok && state.error) {
    return (
      <p
        role="alert"
        className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
      >
        {state.error}
      </p>
    );
  }
  return null;
}

export function OtherIncomeClient({
  selectedMonth,
  todayKolkata,
  items,
  activeTotal,
}: {
  selectedMonth: string;
  todayKolkata: string;
  items: OtherIncomeItem[];
  activeTotal: string;
}) {
  const router = useRouter();
  const [notice, setNotice] = useState<ExpenseActionResult>(initialState);
  const [addOpen, setAddOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<OtherIncomeItem | null>(null);
  const [voidTarget, setVoidTarget] = useState<OtherIncomeItem | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [historyTarget, setHistoryTarget] = useState<OtherIncomeItem | null>(null);
  const [isVoiding, startVoidTransition] = useTransition();

  const [addState, addFormAction, isAdding] = useActionState(
    async (prev: ExpenseActionResult, formData: FormData) => {
      const res = await createOtherIncomeAction(prev, formData);
      if (res.ok) {
        setAddOpen(false);
        setNotice(res);
      }
      return res;
    },
    initialState,
  );

  const [editState, editFormAction, isEditing] = useActionState(
    async (prev: ExpenseActionResult, formData: FormData) => {
      const res = await updateOtherIncomeAction(prev, formData);
      if (res.ok) {
        setEditTarget(null);
        setNotice(res);
      }
      return res;
    },
    initialState,
  );

  function handleConfirmVoid() {
    if (!voidTarget) return;
    startVoidTransition(async () => {
      const res = await voidOtherIncomeAction({
        incomeId: voidTarget.id,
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
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Other income</h1>
          <p className="text-sm text-muted-foreground">
            Monthly total (active only):{" "}
            <strong className="text-foreground">{formatInr(activeTotal)}</strong>
          </p>
        </div>

        <Button type="button" onClick={() => setAddOpen(true)}>
          <Plus className="mr-2 size-4" />
          Add income
        </Button>
      </div>

      <Feedback state={notice} />

      <div className="space-y-1 sm:w-48">
        <Label htmlFor="inc-month">Month</Label>
        <Input
          id="inc-month"
          type="month"
          value={selectedMonth}
          onChange={(e) => {
            if (e.target.value) {
              router.push(`/admin/other-income?month=${e.target.value}`);
            }
          }}
        />
      </div>

      {items.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No other income recorded for this month.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <Card key={item.id}>
              <CardContent className="flex flex-col gap-3 pt-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{item.title}</span>
                    {item.status === "void" ? (
                      <Badge variant="secondary">Void</Badge>
                    ) : null}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {item.receivedOn} · {MONEY_METHOD_LABELS[item.method]}
                    {item.referenceNo ? ` · Ref: ${item.referenceNo}` : ""}
                  </p>
                  {item.status === "void" && item.voidReason ? (
                    <p className="text-xs text-destructive">
                      Void reason: {item.voidReason}
                    </p>
                  ) : null}
                </div>

                <div className="flex flex-col items-start gap-2 sm:items-end">
                  <span
                    className={`text-base font-semibold ${
                      item.status === "void"
                        ? "text-muted-foreground line-through"
                        : ""
                    }`}
                  >
                    {formatInr(item.amount)}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setHistoryTarget(item)}
                    >
                      <History className="mr-1 size-3.5" />
                      History
                    </Button>
                    {item.status === "active" ? (
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setEditTarget(item)}
                        >
                          <Pencil className="mr-1 size-3.5" />
                          Edit
                        </Button>
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          onClick={() => {
                            setVoidReason("");
                            setVoidTarget(item);
                          }}
                        >
                          Void
                        </Button>
                      </>
                    ) : null}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Add income dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add other income</DialogTitle>
          </DialogHeader>
          <form action={addFormAction} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="add-inc-title">Title</Label>
              <Input id="add-inc-title" name="title" required disabled={isAdding} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="add-inc-amount">Amount (INR)</Label>
                <Input
                  id="add-inc-amount"
                  name="amount"
                  type="text"
                  inputMode="decimal"
                  required
                  disabled={isAdding}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="add-inc-date">Received date</Label>
                <Input
                  id="add-inc-date"
                  name="receivedOn"
                  type="date"
                  defaultValue={todayKolkata}
                  required
                  disabled={isAdding}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="add-inc-method">Method</Label>
                <select
                  id="add-inc-method"
                  name="method"
                  defaultValue="upi"
                  className={selectClassName}
                  disabled={isAdding}
                >
                  <option value="cash">Cash</option>
                  <option value="upi">UPI</option>
                  <option value="bank_transfer">Bank transfer</option>
                  <option value="cheque">Cheque</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="add-inc-ref">Reference no. (optional)</Label>
                <Input id="add-inc-ref" name="referenceNo" disabled={isAdding} />
              </div>
            </div>
            <Feedback state={addState} />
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
                {isAdding ? "Saving..." : "Save income"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit income dialog */}
      <Dialog
        open={Boolean(editTarget)}
        onOpenChange={(open) => {
          if (!open) setEditTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit income</DialogTitle>
            <DialogDescription>
              A reason is required. Old and new values stay in audit history.
            </DialogDescription>
          </DialogHeader>
          {editTarget ? (
            <form
              key={editTarget.id}
              action={editFormAction}
              className="space-y-3"
            >
              <input type="hidden" name="incomeId" value={editTarget.id} />
              <div className="space-y-1.5">
                <Label htmlFor="edit-inc-title">Title</Label>
                <Input
                  id="edit-inc-title"
                  name="title"
                  defaultValue={editTarget.title}
                  required
                  disabled={isEditing}
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="edit-inc-amount">Amount (INR)</Label>
                  <Input
                    id="edit-inc-amount"
                    name="amount"
                    type="text"
                    inputMode="decimal"
                    defaultValue={editTarget.amount}
                    required
                    disabled={isEditing}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-inc-date">Received date</Label>
                  <Input
                    id="edit-inc-date"
                    name="receivedOn"
                    type="date"
                    defaultValue={editTarget.receivedOn}
                    required
                    disabled={isEditing}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-inc-method">Method</Label>
                  <select
                    id="edit-inc-method"
                    name="method"
                    defaultValue={editTarget.method}
                    className={selectClassName}
                    disabled={isEditing}
                  >
                    <option value="cash">Cash</option>
                    <option value="upi">UPI</option>
                    <option value="bank_transfer">Bank transfer</option>
                    <option value="cheque">Cheque</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-inc-ref">Reference no. (optional)</Label>
                  <Input
                    id="edit-inc-ref"
                    name="referenceNo"
                    defaultValue={editTarget.referenceNo ?? ""}
                    disabled={isEditing}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-inc-reason">Reason for edit (required)</Label>
                <Input
                  id="edit-inc-reason"
                  name="editReason"
                  required
                  disabled={isEditing}
                />
              </div>
              <Feedback state={editState} />
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEditTarget(null)}
                  disabled={isEditing}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={isEditing}>
                  {isEditing ? "Saving..." : "Save changes"}
                </Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Void dialog */}
      <Dialog
        open={Boolean(voidTarget)}
        onOpenChange={(open) => {
          if (!open) setVoidTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Void &ldquo;{voidTarget?.title}&rdquo;?</DialogTitle>
            <DialogDescription>
              It will be kept for history and excluded from monthly totals.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="void-inc-reason">Reason (required)</Label>
            <Input
              id="void-inc-reason"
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

      {/* History dialog */}
      <Dialog
        open={Boolean(historyTarget)}
        onOpenChange={(open) => {
          if (!open) setHistoryTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>History: {historyTarget?.title}</DialogTitle>
          </DialogHeader>
          <div className="max-h-80 space-y-3 overflow-y-auto text-xs">
            {(historyTarget?.history ?? []).length === 0 ? (
              <p className="text-muted-foreground">No history records.</p>
            ) : (
              historyTarget?.history.map((entry) => {
                const reason =
                  (entry.newData?.last_edit_reason as string | undefined) ??
                  (entry.newData?.void_reason as string | undefined);
                return (
                  <div
                    key={entry.id}
                    className="space-y-1 rounded-md border border-border p-2.5"
                  >
                    <div className="flex items-center justify-between font-medium">
                      <span>{entry.action}</span>
                      <span className="text-muted-foreground">
                        {new Date(entry.createdAt).toLocaleString("en-IN", {
                          timeZone: "Asia/Kolkata",
                        })}
                      </span>
                    </div>
                    {reason ? <p>Reason: {reason}</p> : null}
                    {entry.oldData && entry.newData ? (
                      <p className="text-muted-foreground">
                        Amount: {String(entry.oldData.amount ?? "")} →{" "}
                        {String(entry.newData.amount ?? "")} | Title:{" "}
                        {String(entry.oldData.title ?? "")} →{" "}
                        {String(entry.newData.title ?? "")}
                      </p>
                    ) : null}
                  </div>
                );
              })
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
