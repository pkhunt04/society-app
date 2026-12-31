"use client";

import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import { BellRing, Megaphone } from "lucide-react";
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
  createAnnouncementAction,
  sendPendingRemindersAction,
  updateAnnouncementStatusAction,
  type NotificationActionResult,
} from "@/features/notifications/actions";
import type {
  AnnouncementItem,
  JobRunItem,
  ReminderPreviewData,
} from "@/features/notifications/queries";
import { formatInr } from "@/lib/money";

const initialState: NotificationActionResult = { ok: false };

const JOB_LABELS: Record<string, string> = {
  generate_monthly_charges: "Monthly charges (1st of month, 06:05 IST)",
  pending_reminders: "Pending reminders (3 days before & after due day, 09:00 IST)",
};

export function AnnouncementsAdminClient({
  announcements,
  preview,
  jobRuns,
}: {
  announcements: AnnouncementItem[];
  preview: ReminderPreviewData;
  jobRuns: JobRunItem[];
}) {
  const [notice, setNotice] = useState<NotificationActionResult>(initialState);
  const [reminderOpen, setReminderOpen] = useState(false);
  const [isMutating, startTransition] = useTransition();

  const [createState, createFormAction, isCreating] = useActionState(
    async (prev: NotificationActionResult, formData: FormData) => {
      const res = await createAnnouncementAction(prev, formData);
      if (res.ok) setNotice(res);
      return res;
    },
    initialState,
  );

  function handleStatusChange(
    id: string,
    status: "draft" | "published" | "archived",
  ) {
    startTransition(async () => {
      const res = await updateAnnouncementStatusAction({ id, status });
      setNotice(res);
    });
  }

  function handleSendReminders() {
    startTransition(async () => {
      const res = await sendPendingRemindersAction();
      setNotice(res);
      setReminderOpen(false);
    });
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Announcements &amp; Reminders
          </h1>
          <p className="text-sm text-muted-foreground">
            Send notices to residents and monitor scheduled jobs.
          </p>
        </div>

        <Button type="button" onClick={() => setReminderOpen(true)}>
          <BellRing className="mr-2 size-4" />
          Send reminder
        </Button>
      </div>

      {!preview.notificationsEnabled ? (
        <p className="rounded-md border border-border bg-muted px-3 py-2 text-sm text-muted-foreground">
          <strong>Send notifications</strong> is currently OFF in{" "}
          <Link href="/admin/settings" className="underline">
            Settings
          </Link>
          . No in-app notifications will be created until you turn it on.
          Skipped events are never sent later.
        </p>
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

      {/* Write announcement */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Megaphone className="size-4" />
            New announcement
          </CardTitle>
          <CardDescription>
            Publishing notifies all active members when notifications are ON.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form action={createFormAction} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="ann-title">Title</Label>
              <Input
                id="ann-title"
                name="title"
                required
                disabled={isCreating}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ann-body">Message</Label>
              <textarea
                id="ann-body"
                name="body"
                rows={4}
                required
                disabled={isCreating}
                className="flex w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                type="submit"
                name="status"
                value="published"
                disabled={isCreating}
              >
                {isCreating ? "Saving..." : "Publish now"}
              </Button>
              <Button
                type="submit"
                name="status"
                value="draft"
                variant="outline"
                disabled={isCreating}
              >
                Save as draft
              </Button>
            </div>

            {!createState.ok && createState.error ? (
              <p
                role="alert"
                className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {createState.error}
              </p>
            ) : null}
          </form>
        </CardContent>
      </Card>

      {/* Existing announcements */}
      <Card>
        <CardHeader>
          <CardTitle>Announcements</CardTitle>
        </CardHeader>
        <CardContent>
          {announcements.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No announcements yet.
            </p>
          ) : (
            <div className="divide-y divide-border">
              {announcements.map((a) => (
                <div key={a.id} className="space-y-2 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{a.title}</span>
                      <Badge
                        variant={
                          a.status === "published" ? "default" : "secondary"
                        }
                        className="capitalize"
                      >
                        {a.status}
                      </Badge>
                    </div>
                    <div className="flex gap-1.5">
                      {a.status !== "published" ? (
                        <Button
                          type="button"
                          size="sm"
                          disabled={isMutating}
                          onClick={() => handleStatusChange(a.id, "published")}
                        >
                          Publish
                        </Button>
                      ) : null}
                      {a.status !== "archived" ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isMutating}
                          onClick={() => handleStatusChange(a.id, "archived")}
                        >
                          Archive
                        </Button>
                      ) : null}
                    </div>
                  </div>
                  <p className="whitespace-pre-line text-sm text-muted-foreground">
                    {a.body}
                  </p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Scheduled jobs status */}
      <Card>
        <CardHeader>
          <CardTitle>Scheduled jobs status</CardTitle>
          <CardDescription>
            Automatic Supabase Cron runs in Asia/Kolkata time.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {["generate_monthly_charges", "pending_reminders"].map((name) => {
            const run = jobRuns.find((r) => r.jobName === name);
            return (
              <div
                key={name}
                className="flex flex-col gap-1 rounded-md border border-border p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="font-medium">{JOB_LABELS[name] ?? name}</p>
                  {run ? (
                    <p className="text-xs text-muted-foreground">
                      Last run:{" "}
                      {new Date(run.startedAt).toLocaleString("en-IN", {
                        timeZone: "Asia/Kolkata",
                      })}
                      {run.errorMessage ? ` — Error: ${run.errorMessage}` : ""}
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Has not run yet.
                    </p>
                  )}
                </div>
                {run ? (
                  <Badge
                    variant={
                      run.status === "failed"
                        ? "destructive"
                        : run.status === "success"
                          ? "default"
                          : "secondary"
                    }
                    className="w-fit capitalize"
                  >
                    {run.status}
                  </Badge>
                ) : (
                  <Badge variant="outline" className="w-fit">
                    Pending
                  </Badge>
                )}
              </div>
            );
          })}
        </CardContent>
      </Card>

      {/* Send reminder preview dialog */}
      <Dialog open={reminderOpen} onOpenChange={setReminderOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Send pending payment reminders</DialogTitle>
            <DialogDescription>
              Only active current residents of flats with pending dues will
              receive this reminder. Running it twice today will not create
              duplicates.
            </DialogDescription>
          </DialogHeader>

          {!preview.notificationsEnabled ? (
            <p className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              Notifications are OFF in Settings, so sending will skip all
              recipients.
            </p>
          ) : null}

          <div className="max-h-60 space-y-2 overflow-y-auto rounded-md border border-border p-3 text-sm">
            {preview.recipients.length === 0 ? (
              <p className="text-muted-foreground">
                No active residents currently owe maintenance dues.
              </p>
            ) : (
              preview.recipients.map((r) => (
                <div
                  key={r.flatId}
                  className="flex items-center justify-between gap-2"
                >
                  <span>
                    Flat {r.flatNumber} — {r.residentName}
                  </span>
                  <span className="font-medium">{formatInr(r.pending)}</span>
                </div>
              ))
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setReminderOpen(false)}
              disabled={isMutating}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={
                isMutating ||
                !preview.notificationsEnabled ||
                preview.recipients.length === 0
              }
              onClick={handleSendReminders}
            >
              {isMutating ? "Sending..." : "Confirm & send"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
