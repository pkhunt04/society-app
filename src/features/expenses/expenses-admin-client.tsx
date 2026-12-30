"use client";

import { useRouter } from "next/navigation";
import { useActionState, useRef, useState, useTransition } from "react";
import { Camera, FileText, History, Pencil, Plus, Tags } from "lucide-react";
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
  createCategoryAction,
  createExpenseAction,
  setCategoryActiveAction,
  updateCategoryAction,
  updateExpenseAction,
  voidExpenseAction,
  type ExpenseActionResult,
} from "@/features/expenses/actions";
import type { CategoryItem, ExpenseItem } from "@/features/expenses/queries";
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

export function ExpensesAdminClient({
  selectedMonth,
  selectedCategoryId,
  todayKolkata,
  categories,
  expenses,
  activeTotal,
}: {
  selectedMonth: string;
  selectedCategoryId: string;
  todayKolkata: string;
  categories: CategoryItem[];
  expenses: ExpenseItem[];
  activeTotal: string;
}) {
  const router = useRouter();
  const activeCategories = categories.filter((c) => c.isActive);

  const [notice, setNotice] = useState<ExpenseActionResult>(initialState);
  const [addOpen, setAddOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<ExpenseItem | null>(null);
  const [voidTarget, setVoidTarget] = useState<ExpenseItem | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [historyTarget, setHistoryTarget] = useState<ExpenseItem | null>(null);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editingCatName, setEditingCatName] = useState("");

  const [capturedAddFile, setCapturedAddFile] = useState<File | null>(null);
  const [capturedEditFile, setCapturedEditFile] = useState<File | null>(null);
  const addCameraRef = useRef<HTMLInputElement>(null);
  const editCameraRef = useRef<HTMLInputElement>(null);

  const [isMutating, startTransition] = useTransition();

  const [addState, addFormAction, isAdding] = useActionState(
    async (prev: ExpenseActionResult, formData: FormData) => {
      if (capturedAddFile) {
        formData.set("billFile", capturedAddFile);
      }
      const res = await createExpenseAction(prev, formData);
      if (res.ok) {
        setAddOpen(false);
        setCapturedAddFile(null);
        setNotice(res);
      }
      return res;
    },
    initialState,
  );

  const [editState, editFormAction, isEditing] = useActionState(
    async (prev: ExpenseActionResult, formData: FormData) => {
      if (capturedEditFile) {
        formData.set("billFile", capturedEditFile);
      }
      const res = await updateExpenseAction(prev, formData);
      if (res.ok) {
        setEditTarget(null);
        setCapturedEditFile(null);
        setNotice(res);
      }
      return res;
    },
    initialState,
  );

  const [catState, catFormAction, isAddingCat] = useActionState(
    async (prev: ExpenseActionResult, formData: FormData) => {
      const res = await createCategoryAction(prev, formData);
      if (res.ok) {
        setNotice(res);
      }
      return res;
    },
    initialState,
  );

  function updateFilters(month: string, categoryId: string) {
    const params = new URLSearchParams();
    params.set("month", month);
    if (categoryId && categoryId !== "all") {
      params.set("category", categoryId);
    }
    router.push(`/admin/expenses?${params.toString()}`);
  }

  function handleConfirmVoid() {
    if (!voidTarget) return;
    startTransition(async () => {
      const res = await voidExpenseAction({
        expenseId: voidTarget.id,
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
          <h1 className="text-2xl font-semibold tracking-tight">Expenses</h1>
          <p className="text-sm text-muted-foreground">
            Monthly total (active only):{" "}
            <strong className="text-foreground">{formatInr(activeTotal)}</strong>
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setCategoriesOpen(true)}
          >
            <Tags className="mr-2 size-4" />
            Categories
          </Button>
          <Button
            type="button"
            onClick={() => {
              setCapturedAddFile(null);
              setAddOpen(true);
            }}
            disabled={activeCategories.length === 0}
          >
            <Plus className="mr-2 size-4" />
            Add expense
          </Button>
        </div>
      </div>

      {activeCategories.length === 0 ? (
        <p className="rounded-md border border-border bg-muted px-3 py-2 text-sm text-muted-foreground">
          Add at least one expense category using <strong>Categories</strong>{" "}
          before recording an expense.
        </p>
      ) : null}

      <Feedback state={notice} />

      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="space-y-1 sm:w-48">
          <Label htmlFor="exp-month">Month</Label>
          <Input
            id="exp-month"
            type="month"
            value={selectedMonth}
            onChange={(e) => {
              if (e.target.value) updateFilters(e.target.value, selectedCategoryId);
            }}
          />
        </div>
        <div className="space-y-1 sm:w-56">
          <Label htmlFor="exp-cat-filter">Category</Label>
          <select
            id="exp-cat-filter"
            value={selectedCategoryId}
            onChange={(e) => updateFilters(selectedMonth, e.target.value)}
            className={selectClassName}
          >
            <option value="all">All categories</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
                {cat.isActive ? "" : " (inactive)"}
              </option>
            ))}
          </select>
        </div>
      </div>

      {expenses.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No expenses found for this month and filter.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {expenses.map((exp) => (
            <Card key={exp.id}>
              <CardContent className="flex flex-col gap-3 pt-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{exp.title}</span>
                    <Badge variant="outline">{exp.categoryName}</Badge>
                    {exp.status === "void" ? (
                      <Badge variant="secondary">Void</Badge>
                    ) : null}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {exp.expenseDate} · {MONEY_METHOD_LABELS[exp.method]}
                  </p>
                  {exp.description ? (
                    <p className="text-sm text-muted-foreground">
                      {exp.description}
                    </p>
                  ) : null}
                  {exp.status === "void" && exp.voidReason ? (
                    <p className="text-xs text-destructive">
                      Void reason: {exp.voidReason}
                    </p>
                  ) : null}
                </div>

                <div className="flex flex-col items-start gap-2 sm:items-end">
                  <span
                    className={`text-base font-semibold ${
                      exp.status === "void"
                        ? "text-muted-foreground line-through"
                        : ""
                    }`}
                  >
                    {formatInr(exp.amount)}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {exp.receiptPath ? (
                      <a
                        href={`/api/expenses/bill?expenseId=${exp.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-8 items-center rounded-md border border-input px-2.5 text-xs font-medium hover:bg-muted"
                      >
                        <FileText className="mr-1 size-3.5" />
                        Bill
                      </a>
                    ) : null}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setHistoryTarget(exp)}
                    >
                      <History className="mr-1 size-3.5" />
                      History
                    </Button>
                    {exp.status === "active" ? (
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setCapturedEditFile(null);
                            setEditTarget(exp);
                          }}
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
                            setVoidTarget(exp);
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

      {/* Add expense dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Add expense</DialogTitle>
            <DialogDescription>
              Optional bill upload: JPG, PNG, or PDF up to 5 MB.
            </DialogDescription>
          </DialogHeader>
          <form action={addFormAction} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="add-exp-title">Title</Label>
              <Input id="add-exp-title" name="title" required disabled={isAdding} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="add-exp-cat">Category</Label>
                <select
                  id="add-exp-cat"
                  name="categoryId"
                  defaultValue=""
                  required
                  className={selectClassName}
                  disabled={isAdding}
                >
                  <option value="" disabled>
                    Select...
                  </option>
                  {activeCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="add-exp-amount">Amount (INR)</Label>
                <Input
                  id="add-exp-amount"
                  name="amount"
                  type="text"
                  inputMode="decimal"
                  required
                  disabled={isAdding}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="add-exp-date">Date</Label>
                <Input
                  id="add-exp-date"
                  name="expenseDate"
                  type="date"
                  defaultValue={todayKolkata}
                  required
                  disabled={isAdding}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="add-exp-method">Method</Label>
                <select
                  id="add-exp-method"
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
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="add-exp-desc">Description (optional)</Label>
              <Input id="add-exp-desc" name="description" disabled={isAdding} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="add-exp-bill">Bill (optional: JPG, PNG, PDF, max 5 MB)</Label>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  id="add-exp-bill"
                  name="billFile"
                  type="file"
                  accept="image/jpeg,image/png,application/pdf"
                  disabled={isAdding}
                  onChange={() => setCapturedAddFile(null)}
                  className="flex-1"
                />
                <input
                  ref={addCameraRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0] ?? null;
                    setCapturedAddFile(file);
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => addCameraRef.current?.click()}
                  disabled={isAdding}
                >
                  <Camera className="mr-1.5 size-4" />
                  Take photo
                </Button>
              </div>
              {capturedAddFile ? (
                <p className="text-xs text-muted-foreground">
                  Camera photo selected: {capturedAddFile.name}
                </p>
              ) : null}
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
                {isAdding ? "Saving..." : "Save expense"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit expense dialog */}
      <Dialog
        open={Boolean(editTarget)}
        onOpenChange={(open) => {
          if (!open) setEditTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit expense</DialogTitle>
            <DialogDescription>
              A reason is required. Old and new values stay in audit history;
              replacing a bill keeps the previous file.
            </DialogDescription>
          </DialogHeader>
          {editTarget ? (
            <form
              key={editTarget.id}
              action={editFormAction}
              className="space-y-3"
            >
              <input type="hidden" name="expenseId" value={editTarget.id} />
              <div className="space-y-1.5">
                <Label htmlFor="edit-exp-title">Title</Label>
                <Input
                  id="edit-exp-title"
                  name="title"
                  defaultValue={editTarget.title}
                  required
                  disabled={isEditing}
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="edit-exp-cat">Category</Label>
                  <select
                    id="edit-exp-cat"
                    name="categoryId"
                    defaultValue={editTarget.categoryId}
                    className={selectClassName}
                    disabled={isEditing}
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-exp-amount">Amount (INR)</Label>
                  <Input
                    id="edit-exp-amount"
                    name="amount"
                    type="text"
                    inputMode="decimal"
                    defaultValue={editTarget.amount}
                    required
                    disabled={isEditing}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-exp-date">Date</Label>
                  <Input
                    id="edit-exp-date"
                    name="expenseDate"
                    type="date"
                    defaultValue={editTarget.expenseDate}
                    required
                    disabled={isEditing}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-exp-method">Method</Label>
                  <select
                    id="edit-exp-method"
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
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-exp-desc">Description (optional)</Label>
                <Input
                  id="edit-exp-desc"
                  name="description"
                  defaultValue={editTarget.description ?? ""}
                  disabled={isEditing}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-exp-bill">Replace bill (optional)</Label>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    id="edit-exp-bill"
                    name="billFile"
                    type="file"
                    accept="image/jpeg,image/png,application/pdf"
                    disabled={isEditing}
                    onChange={() => setCapturedEditFile(null)}
                    className="flex-1"
                  />
                  <input
                    ref={editCameraRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0] ?? null;
                      setCapturedEditFile(file);
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => editCameraRef.current?.click()}
                    disabled={isEditing}
                  >
                    <Camera className="mr-1.5 size-4" />
                    Take photo
                  </Button>
                </div>
                {capturedEditFile ? (
                  <p className="text-xs text-muted-foreground">
                    Camera photo selected: {capturedEditFile.name}
                  </p>
                ) : null}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-exp-reason">Reason for edit (required)</Label>
                <Input
                  id="edit-exp-reason"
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

      {/* Void confirmation dialog */}
      <Dialog
        open={Boolean(voidTarget)}
        onOpenChange={(open) => {
          if (!open) setVoidTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Void expense &ldquo;{voidTarget?.title}&rdquo;?</DialogTitle>
            <DialogDescription>
              It will be excluded from totals and hidden from members.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="void-exp-reason">Reason (required)</Label>
            <Input
              id="void-exp-reason"
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              disabled={isMutating}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setVoidTarget(null)}
              disabled={isMutating}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={isMutating || !voidReason.trim()}
              onClick={handleConfirmVoid}
            >
              {isMutating ? "Voiding..." : "Confirm void"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit history dialog */}
      <Dialog
        open={Boolean(historyTarget)}
        onOpenChange={(open) => {
          if (!open) setHistoryTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>History: {historyTarget?.title}</DialogTitle>
            <DialogDescription>
              Recorded automatically in audit_log (including replaced bills).
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-80 space-y-3 overflow-y-auto text-xs">
            {(historyTarget?.history ?? []).length === 0 ? (
              <p className="text-muted-foreground">No history records.</p>
            ) : (
              historyTarget?.history.map((entry) => {
                const reason =
                  (entry.newData?.last_edit_reason as string | undefined) ??
                  (entry.newData?.void_reason as string | undefined);
                const oldPath = entry.oldData?.receipt_path as string | undefined;
                const newPath = entry.newData?.receipt_path as string | undefined;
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
                    {oldPath && oldPath !== newPath ? (
                      <a
                        href={`/api/expenses/bill?expenseId=${historyTarget.id}&path=${encodeURIComponent(oldPath)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-block underline"
                      >
                        View previous bill
                      </a>
                    ) : null}
                  </div>
                );
              })
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Categories dialog */}
      <Dialog open={categoriesOpen} onOpenChange={setCategoriesOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Expense categories</DialogTitle>
            <DialogDescription>
              No categories are preset. Categories can be deactivated, never
              deleted.
            </DialogDescription>
          </DialogHeader>

          <form action={catFormAction} className="flex gap-2">
            <Input name="name" placeholder="New category name" required disabled={isAddingCat} />
            <Button type="submit" disabled={isAddingCat}>
              Add
            </Button>
          </form>
          <Feedback state={catState} />

          <div className="max-h-64 divide-y divide-border overflow-y-auto text-sm">
            {categories.length === 0 ? (
              <p className="py-4 text-center text-muted-foreground">
                No categories added yet.
              </p>
            ) : (
              categories.map((cat) => (
                <div
                  key={cat.id}
                  className="flex items-center justify-between gap-2 py-2"
                >
                  {editingCatId === cat.id ? (
                    <div className="flex flex-1 gap-1.5">
                      <Input
                        value={editingCatName}
                        onChange={(e) => setEditingCatName(e.target.value)}
                        className="h-8"
                      />
                      <Button
                        type="button"
                        size="sm"
                        disabled={isMutating}
                        onClick={() => {
                          startTransition(async () => {
                            const res = await updateCategoryAction({
                              id: cat.id,
                              name: editingCatName,
                            });
                            setNotice(res);
                            if (res.ok) setEditingCatId(null);
                          });
                        }}
                      >
                        Save
                      </Button>
                    </div>
                  ) : (
                    <span className={cat.isActive ? "" : "text-muted-foreground line-through"}>
                      {cat.name}
                    </span>
                  )}

                  <div className="flex gap-1">
                    {editingCatId !== cat.id ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setEditingCatId(cat.id);
                          setEditingCatName(cat.name);
                        }}
                      >
                        Rename
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isMutating}
                      onClick={() => {
                        startTransition(async () => {
                          const res = await setCategoryActiveAction({
                            id: cat.id,
                            isActive: !cat.isActive,
                          });
                          setNotice(res);
                        });
                      }}
                    >
                      {cat.isActive ? "Deactivate" : "Reactivate"}
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
