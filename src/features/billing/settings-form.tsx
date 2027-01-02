"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  saveSocietySettingsAction,
  type BillingActionResult,
} from "@/features/billing/actions";
import type { SocietySettingsData } from "@/features/billing/queries";

const initialState: BillingActionResult = { ok: false };

export function SettingsForm({
  settings,
}: {
  settings: SocietySettingsData | null;
}) {
  const [notificationsEnabled, setNotificationsEnabled] = useState(
    settings?.notificationsEnabled ?? false,
  );
  const [state, formAction, isPending] = useActionState(
    saveSocietySettingsAction,
    initialState,
  );

  return (
    <Card className="mx-auto max-w-xl">
      <CardHeader>
        <CardTitle>Society settings</CardTitle>
        <CardDescription>
          Required before generating monthly maintenance charges. No default
          values are pre-filled.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form action={formAction} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="name">Society name</Label>
            <Input
              id="name"
              name="name"
              defaultValue={settings?.name ?? ""}
              required
              disabled={isPending}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="dueDay">Monthly due day (1–28)</Label>
              <Input
                id="dueDay"
                name="dueDay"
                type="number"
                min={1}
                max={28}
                step={1}
                defaultValue={settings?.dueDay ?? ""}
                required
                disabled={isPending}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="openingDate">Opening date</Label>
              <Input
                id="openingDate"
                name="openingDate"
                type="date"
                defaultValue={settings?.openingDate ?? ""}
                required
                disabled={isPending}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="openingCash">Opening cash (INR)</Label>
              <Input
                id="openingCash"
                name="openingCash"
                type="text"
                inputMode="decimal"
                defaultValue={settings?.openingCash ?? ""}
                required
                disabled={isPending}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="openingBank">Opening bank (INR)</Label>
              <Input
                id="openingBank"
                name="openingBank"
                type="text"
                inputMode="decimal"
                defaultValue={settings?.openingBank ?? ""}
                required
                disabled={isPending}
              />
            </div>
          </div>

          <label className="flex items-start gap-3 rounded-md border border-border bg-muted/40 p-3 text-sm">
            <input
              type="checkbox"
              name="notificationsEnabled"
              checked={notificationsEnabled}
              onChange={(e) => setNotificationsEnabled(e.target.checked)}
              disabled={isPending}
              className="mt-0.5 size-4 accent-primary"
            />
            <span>
              <span className="font-medium">Send notifications</span>
              <span className="block text-xs text-muted-foreground">
                Off by default so entering old register data sends nothing.
                Skipped events are never sent later.
              </span>
            </span>
          </label>

          {state.ok && state.message ? (
            <p
              role="status"
              className="rounded-md border border-border bg-muted px-3 py-2 text-sm text-foreground"
            >
              {state.message}
            </p>
          ) : null}

          {!state.ok && state.error ? (
            <p
              role="alert"
              className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {state.error}
            </p>
          ) : null}

          <Button type="submit" disabled={isPending}>
            {isPending ? "Saving..." : "Save settings"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
