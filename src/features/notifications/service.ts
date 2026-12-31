export type NotificationType =
  | "payment_recorded"
  | "payment_voided"
  | "payment_reversed"
  | "expense_added"
  | "expense_edited"
  | "expense_voided"
  | "charge_generated"
  | "announcement_published"
  | "pending_reminder";

export type Actor = {
  userId: string;
  role: "admin" | "member";
  isActive: boolean;
  mustChangePassword: boolean;
};

export function assertActiveAdmin(actor: Actor | null): string | null {
  if (
    !actor ||
    actor.role !== "admin" ||
    !actor.isActive ||
    actor.mustChangePassword
  ) {
    return "Only an active admin can perform this action.";
  }
  return null;
}

export function validateAnnouncementInput(
  actor: Actor | null,
  input: { title: string; body: string; status: string },
):
  | {
      ok: true;
      data: {
        title: string;
        body: string;
        status: "draft" | "published" | "archived";
      };
    }
  | { ok: false; error: string } {
  const authError = assertActiveAdmin(actor);
  if (authError) return { ok: false, error: authError };

  const title = input.title.trim();
  if (!title) return { ok: false, error: "Title is required." };

  const body = input.body.trim();
  if (!body) return { ok: false, error: "Message body is required." };

  if (
    input.status !== "draft" &&
    input.status !== "published" &&
    input.status !== "archived"
  ) {
    return { ok: false, error: "Select a valid status." };
  }

  return { ok: true, data: { title, body, status: input.status } };
}

/**
 * Pure reference helper for reminder date matching (mirrors run_scheduled_pending_reminders).
 * Returns event tag (e.g. 'auto:2026-02:pre3' or 'auto:2026-01:post3') or null.
 */
export function getScheduledReminderTag(
  todayIso: string,
  dueDay: number,
): string | null {
  if (dueDay < 1 || dueDay > 28) return null;

  const parseUtc = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  };
  const addDays = (dt: Date, days: number) =>
    new Date(dt.getTime() + days * 24 * 60 * 60 * 1000);
  const sameDay = (a: Date, b: Date) =>
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth() === b.getUTCMonth() &&
    a.getUTCDate() === b.getUTCDate();
  const ym = (dt: Date) =>
    `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;

  const today = parseUtc(todayIso);
  const dueThisMonth = new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), dueDay),
  );
  const dueNextMonth = new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, dueDay),
  );

  if (sameDay(today, addDays(dueThisMonth, -3))) {
    return `auto:${ym(dueThisMonth)}:pre3`;
  }
  if (sameDay(today, addDays(dueNextMonth, -3))) {
    return `auto:${ym(dueNextMonth)}:pre3`;
  }
  if (sameDay(today, addDays(dueThisMonth, 3))) {
    return `auto:${ym(dueThisMonth)}:post3`;
  }
  return null;
}

/**
 * Pure reference dispatcher for unit-testing recipient routing,
 * deduplication (user_id + event_key), and notificationsEnabled = false.
 */
export class InMemoryNotificationDispatcher {
  notificationsEnabled = false;
  records: Array<{ userId: string; type: NotificationType; eventKey: string }> = [];

  private insert(userId: string, type: NotificationType, eventKey: string) {
    if (!this.notificationsEnabled) return false;
    if (this.records.some((r) => r.userId === userId && r.eventKey === eventKey)) {
      return false;
    }
    this.records.push({ userId, type, eventKey });
    return true;
  }

  dispatchFlatEvent(
    currentResidentUserId: string | null,
    isActive: boolean,
    type: NotificationType,
    eventKey: string,
  ) {
    if (!this.notificationsEnabled || !currentResidentUserId || !isActive) return 0;
    return this.insert(currentResidentUserId, type, eventKey) ? 1 : 0;
  }

  dispatchBroadcastToActiveMembers(
    users: Array<{ id: string; role: "admin" | "member"; isActive: boolean }>,
    type: NotificationType,
    eventKey: string,
  ) {
    if (!this.notificationsEnabled) return 0;
    let count = 0;
    for (const u of users) {
      if (u.role === "member" && u.isActive) {
        if (this.insert(u.id, type, eventKey)) count += 1;
      }
    }
    return count;
  }

  dispatchPendingReminders(
    flats: Array<{
      flatId: string;
      pendingPaise: bigint;
      residentUserId: string | null;
      residentActive: boolean;
    }>,
    eventTag: string,
  ) {
    if (!this.notificationsEnabled) return 0;
    let count = 0;
    for (const flat of flats) {
      if (flat.pendingPaise > BigInt(0) && flat.residentUserId && flat.residentActive) {
        if (
          this.insert(
            flat.residentUserId,
            "pending_reminder",
            `reminder:${eventTag}:${flat.flatId}`,
          )
        ) {
          count += 1;
        }
      }
    }
    return count;
  }
}
