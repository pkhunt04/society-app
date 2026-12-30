"use client";

import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import { ArrowLeft } from "lucide-react";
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
  assignResidentAction,
  linkAdminSelfAction,
  moveOutResidentAction,
  resetMemberPasswordAction,
  setFlatActiveAction,
  updateFlatAction,
  updateResidentAction,
} from "@/features/flats/actions";
import type { FlatDetailData } from "@/features/flats/queries";
import type { ActionResult } from "@/features/flats/service";
import { formatInr } from "@/lib/money";

const initialState: ActionResult = { ok: false };

function Feedback({ state }: { state: ActionResult }) {
  if (!state.error && !state.message) return null;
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
  return (
    <p
      role="alert"
      className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
    >
      {state.error}
    </p>
  );
}

const selectClassName =
  "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

export function FlatDetailClient({ flat }: { flat: FlatDetailData }) {
  const [updateFlatState, updateFlatFormAction, isUpdatingFlat] =
    useActionState(updateFlatAction, initialState);
  const [assignState, assignFormAction, isAssigning] = useActionState(
    assignResidentAction,
    initialState,
  );
  const [linkSelfState, linkSelfFormAction, isLinkingSelf] = useActionState(
    linkAdminSelfAction,
    initialState,
  );
  const [editResidentState, editResidentFormAction, isEditingResident] =
    useActionState(updateResidentAction, initialState);
  const [resetState, resetFormAction, isResetting] = useActionState(
    resetMemberPasswordAction,
    initialState,
  );

  const [deactivateOpen, setDeactivateOpen] = useState(false);
  const [moveOutOpen, setMoveOutOpen] = useState(false);
  const [moveOutDate, setMoveOutDate] = useState("");
  const [statusFeedback, setStatusFeedback] = useState<ActionResult>(initialState);
  const [moveOutFeedback, setMoveOutFeedback] =
    useState<ActionResult>(initialState);
  const [isTogglingActive, startToggleTransition] = useTransition();
  const [isMovingOut, startMoveOutTransition] = useTransition();

  const current = flat.currentResident;

  function handleToggleActive(nextActive: boolean) {
    startToggleTransition(async () => {
      const result = await setFlatActiveAction({
        flatId: flat.id,
        isActive: nextActive,
      });
      setStatusFeedback(result);
      setDeactivateOpen(false);
    });
  }

  function handleConfirmMoveOut() {
    if (!current) return;
    startMoveOutTransition(async () => {
      const result = await moveOutResidentAction({
        residencyId: current.residencyId,
        toDate: moveOutDate,
      });
      setMoveOutFeedback(result);
      if (result.ok) {
        setMoveOutOpen(false);
        setMoveOutDate("");
      }
    });
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <Link
            href="/admin/flats"
            className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-4" />
            Back to flats
          </Link>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">
              Flat {flat.flatNumber}
            </h1>
            {!flat.isActive ? (
              <Badge variant="secondary">Inactive</Badge>
            ) : current ? (
              <Badge>Occupied</Badge>
            ) : (
              <Badge variant="outline">Vacant</Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            Monthly maintenance: {formatInr(flat.monthlyAmount)}
          </p>
        </div>

        {flat.isActive ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => setDeactivateOpen(true)}
            disabled={isTogglingActive}
          >
            Deactivate flat
          </Button>
        ) : (
          <Button
            type="button"
            onClick={() => handleToggleActive(true)}
            disabled={isTogglingActive}
          >
            {isTogglingActive ? "Reactivating..." : "Reactivate flat"}
          </Button>
        )}
      </div>

      <Feedback state={statusFeedback} />

      {/* Edit flat details */}
      <Card>
        <CardHeader>
          <CardTitle>Flat details</CardTitle>
          <CardDescription>
            Flats cannot be deleted. Deactivate instead to keep history.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form action={updateFlatFormAction} className="space-y-4">
            <input type="hidden" name="flatId" value={flat.id} />

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="edit-flat-number">Flat number</Label>
                <Input
                  id="edit-flat-number"
                  name="flatNumber"
                  defaultValue={flat.flatNumber}
                  required
                  disabled={isUpdatingFlat}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="edit-monthly-amount">
                  Monthly amount (INR)
                </Label>
                <Input
                  id="edit-monthly-amount"
                  name="monthlyAmount"
                  type="text"
                  inputMode="decimal"
                  defaultValue={flat.monthlyAmount}
                  required
                  disabled={isUpdatingFlat}
                />
              </div>
            </div>

            <Feedback state={updateFlatState} />

            <Button type="submit" disabled={isUpdatingFlat}>
              {isUpdatingFlat ? "Saving..." : "Save flat"}
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Current resident OR Assign / Link forms */}
      {current ? (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle>Current resident</CardTitle>
                  <CardDescription>
                    Move-in date: {current.fromDate}
                  </CardDescription>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Badge variant="outline" className="capitalize">
                    {current.relation}
                  </Badge>
                  {current.role === "admin" ? (
                    <Badge variant="secondary">Admin account</Badge>
                  ) : null}
                  {current.mustChangePassword ? (
                    <Badge variant="secondary">Password change pending</Badge>
                  ) : null}
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-6">
              <form action={editResidentFormAction} className="space-y-4">
                <input
                  type="hidden"
                  name="residencyId"
                  value={current.residencyId}
                />

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="edit-res-name">Full name</Label>
                    <Input
                      id="edit-res-name"
                      name="fullName"
                      defaultValue={current.fullName}
                      required
                      disabled={isEditingResident}
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="edit-res-mobile">Mobile</Label>
                    <Input
                      id="edit-res-mobile"
                      name="mobile"
                      defaultValue={current.mobile}
                      required
                      disabled={isEditingResident}
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="edit-res-email">Email (optional)</Label>
                    <Input
                      id="edit-res-email"
                      name="email"
                      type="email"
                      defaultValue={current.email}
                      disabled={isEditingResident}
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="edit-res-relation">Relation</Label>
                    <select
                      id="edit-res-relation"
                      name="relation"
                      defaultValue={current.relation}
                      className={selectClassName}
                      disabled={isEditingResident}
                    >
                      <option value="owner">Owner</option>
                      <option value="tenant">Tenant</option>
                    </select>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="edit-res-from">Move-in date</Label>
                    <Input
                      id="edit-res-from"
                      name="fromDate"
                      type="date"
                      defaultValue={current.fromDate}
                      required
                      disabled={isEditingResident}
                    />
                  </div>
                </div>

                <Feedback state={editResidentState} />

                <Button type="submit" disabled={isEditingResident}>
                  {isEditingResident ? "Saving..." : "Save resident details"}
                </Button>
              </form>

              <div className="border-t border-border pt-6">
                <h3 className="mb-1 text-sm font-semibold">Move out resident</h3>
                <p className="mb-3 text-sm text-muted-foreground">
                  {current.role === "admin"
                    ? "Sets the move-out date and keeps history. Your admin login will remain active."
                    : "Sets the move-out date, keeps history, and disables this resident's login."}
                </p>

                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <div className="space-y-2 sm:w-56">
                    <Label htmlFor="move-out-date">Move-out date</Label>
                    <Input
                      id="move-out-date"
                      type="date"
                      value={moveOutDate}
                      onChange={(e) => setMoveOutDate(e.target.value)}
                      required
                    />
                  </div>
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={!moveOutDate || isMovingOut}
                    onClick={() => {
                      setMoveOutFeedback(initialState);
                      setMoveOutOpen(true);
                    }}
                  >
                    Move out
                  </Button>
                </div>

                <div className="mt-3">
                  <Feedback state={moveOutFeedback} />
                </div>
              </div>
            </CardContent>
          </Card>

          {current.role === "member" ? (
            <Card>
              <CardHeader>
                <CardTitle>Reset member password</CardTitle>
                <CardDescription>
                  Sets a new temporary password. The member must change it at
                  their next login. The password is never saved in the audit
                  log.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form action={resetFormAction} className="space-y-4">
                  <input type="hidden" name="flatId" value={flat.id} />
                  <input
                    type="hidden"
                    name="profileId"
                    value={current.profileId}
                  />

                  <div className="space-y-2 sm:max-w-sm">
                    <Label htmlFor="reset-temp-password">
                      New temporary password (min 8 characters)
                    </Label>
                    <Input
                      id="reset-temp-password"
                      name="temporaryPassword"
                      type="password"
                      minLength={8}
                      autoComplete="new-password"
                      required
                      disabled={isResetting}
                    />
                  </div>

                  <Feedback state={resetState} />

                  <Button type="submit" disabled={isResetting}>
                    {isResetting ? "Resetting..." : "Reset password"}
                  </Button>
                </form>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : !flat.isActive ? (
        <Card>
          <CardContent className="py-6 text-sm text-muted-foreground">
            This flat is inactive. Reactivate it above before assigning a
            resident.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Assign new resident</CardTitle>
              <CardDescription>
                Creates a new login for this flat and requires a password change
                on first login.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form action={assignFormAction} className="space-y-4">
                <input type="hidden" name="flatId" value={flat.id} />

                <div className="space-y-2">
                  <Label htmlFor="assign-name">Full name</Label>
                  <Input
                    id="assign-name"
                    name="fullName"
                    required
                    disabled={isAssigning}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="assign-mobile">Mobile</Label>
                  <Input
                    id="assign-mobile"
                    name="mobile"
                    required
                    disabled={isAssigning}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="assign-email">Email (optional)</Label>
                  <Input
                    id="assign-email"
                    name="email"
                    type="email"
                    disabled={isAssigning}
                  />
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="assign-relation">Owner or tenant</Label>
                    <select
                      id="assign-relation"
                      name="relation"
                      defaultValue=""
                      required
                      className={selectClassName}
                      disabled={isAssigning}
                    >
                      <option value="" disabled>
                        Select...
                      </option>
                      <option value="owner">Owner</option>
                      <option value="tenant">Tenant</option>
                    </select>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="assign-from">Move-in date</Label>
                    <Input
                      id="assign-from"
                      name="fromDate"
                      type="date"
                      required
                      disabled={isAssigning}
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="assign-password">
                    Temporary password (min 8 characters)
                  </Label>
                  <Input
                    id="assign-password"
                    name="temporaryPassword"
                    type="password"
                    minLength={8}
                    autoComplete="new-password"
                    required
                    disabled={isAssigning}
                  />
                </div>

                <Feedback state={assignState} />

                <Button type="submit" disabled={isAssigning}>
                  {isAssigning ? "Assigning..." : "Assign resident"}
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Link my admin account</CardTitle>
              <CardDescription>
                If you live in this flat, link your existing admin login without
                creating a second account.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form action={linkSelfFormAction} className="space-y-4">
                <input type="hidden" name="flatId" value={flat.id} />

                <div className="space-y-2">
                  <Label htmlFor="self-relation">Owner or tenant</Label>
                  <select
                    id="self-relation"
                    name="relation"
                    defaultValue=""
                    required
                    className={selectClassName}
                    disabled={isLinkingSelf}
                  >
                    <option value="" disabled>
                      Select...
                    </option>
                    <option value="owner">Owner</option>
                    <option value="tenant">Tenant</option>
                  </select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="self-from">Move-in date</Label>
                  <Input
                    id="self-from"
                    name="fromDate"
                    type="date"
                    required
                    disabled={isLinkingSelf}
                  />
                </div>

                <Feedback state={linkSelfState} />

                <Button type="submit" variant="outline" disabled={isLinkingSelf}>
                  {isLinkingSelf ? "Linking..." : "Link my account"}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Past residents history */}
      <Card>
        <CardHeader>
          <CardTitle>Residency history</CardTitle>
          <CardDescription>
            Previous residents who have moved out of this flat.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {flat.pastResidents.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No past residency records.
            </p>
          ) : (
            <div className="divide-y divide-border">
              {flat.pastResidents.map((past) => (
                <div
                  key={past.residencyId}
                  className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <p className="text-sm font-medium">{past.fullName}</p>
                    <p className="text-xs text-muted-foreground">
                      {past.mobile || "No mobile"} ·{" "}
                      <span className="capitalize">{past.relation}</span>
                    </p>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {past.fromDate} → {past.toDate}
                  </p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Deactivate confirmation dialog */}
      <Dialog open={deactivateOpen} onOpenChange={setDeactivateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Deactivate flat {flat.flatNumber}?</DialogTitle>
            <DialogDescription>
              This flat will be marked inactive instead of deleted. You can
              reactivate it later.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeactivateOpen(false)}
              disabled={isTogglingActive}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => handleToggleActive(false)}
              disabled={isTogglingActive}
            >
              {isTogglingActive ? "Deactivating..." : "Confirm deactivate"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Move out confirmation dialog */}
      <Dialog open={moveOutOpen} onOpenChange={setMoveOutOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Move out {current?.fullName}?</DialogTitle>
            <DialogDescription>
              {current?.role === "admin"
                ? `Their residency will end on ${moveOutDate}. History is kept and your admin login remains active.`
                : `Their residency will end on ${moveOutDate}. History is kept and their login will be disabled immediately.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setMoveOutOpen(false)}
              disabled={isMovingOut}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirmMoveOut}
              disabled={isMovingOut}
            >
              {isMovingOut ? "Moving out..." : "Confirm move out"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

    </div>
  );
}
