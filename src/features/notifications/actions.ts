"use server";

import { revalidatePath } from "next/cache";
import { getAuthContext } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { assertActiveAdmin, validateAnnouncementInput, type Actor } from "./service";

export type NotificationActionResult = {
  ok: boolean;
  error?: string;
  message?: string;
};

async function getActor(): Promise<Actor | null> {
  const auth = await getAuthContext();
  if (!auth) return null;
  return {
    userId: auth.userId,
    role: auth.role,
    isActive: auth.isActive,
    mustChangePassword: auth.mustChangePassword,
  };
}

function revalidateNotificationPaths() {
  revalidatePath("/admin", "layout");
  revalidatePath("/member", "layout");
  revalidatePath("/admin/announcements");
  revalidatePath("/admin/notifications");
  revalidatePath("/member/notifications");
  revalidatePath("/member");
}

export async function markNotificationReadAction(
  notificationId: string,
): Promise<NotificationActionResult> {
  const actor = await getActor();
  if (!actor || !actor.isActive) {
    return { ok: false, error: "Active login required." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_notification_read", {
    p_notification_id: notificationId,
  });

  if (error) return { ok: false, error: error.message };

  revalidateNotificationPaths();
  return { ok: true };
}

export async function markAllNotificationsReadAction(): Promise<NotificationActionResult> {
  const actor = await getActor();
  if (!actor || !actor.isActive) {
    return { ok: false, error: "Active login required." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_all_notifications_read");

  if (error) return { ok: false, error: error.message };

  revalidateNotificationPaths();
  return { ok: true, message: "All notifications marked as read." };
}

export async function createAnnouncementAction(
  _prev: NotificationActionResult,
  formData: FormData,
): Promise<NotificationActionResult> {
  const actor = await getActor();
  const checked = validateAnnouncementInput(actor, {
    title: String(formData.get("title") ?? ""),
    body: String(formData.get("body") ?? ""),
    status: String(formData.get("status") ?? "published"),
  });

  if (!checked.ok || !actor) {
    return { ok: false, error: checked.ok ? "Unauthorized." : checked.error };
  }

  const supabase = await createClient();
  const { error } = await supabase.from("announcements").insert({
    title: checked.data.title,
    body: checked.data.body,
    status: checked.data.status,
    published_at:
      checked.data.status === "published" ? new Date().toISOString() : null,
    created_by: actor.userId,
  });

  if (error) return { ok: false, error: error.message };

  revalidateNotificationPaths();
  return {
    ok: true,
    message:
      checked.data.status === "published"
        ? "Announcement published."
        : "Announcement saved as draft.",
  };
}

export async function updateAnnouncementStatusAction(input: {
  id: string;
  status: "draft" | "published" | "archived";
}): Promise<NotificationActionResult> {
  const actor = await getActor();
  const authError = assertActiveAdmin(actor);
  if (authError) return { ok: false, error: authError };

  const supabase = await createClient();
  const payload: Record<string, string | null> = { status: input.status };
  if (input.status === "published") {
    payload.published_at = new Date().toISOString();
  }

  const { error } = await supabase
    .from("announcements")
    .update(payload)
    .eq("id", input.id);

  if (error) return { ok: false, error: error.message };

  revalidateNotificationPaths();
  return {
    ok: true,
    message:
      input.status === "published"
        ? "Announcement published."
        : input.status === "archived"
          ? "Announcement archived."
          : "Announcement moved to draft.",
  };
}

export async function sendPendingRemindersAction(): Promise<NotificationActionResult> {
  const actor = await getActor();
  const authError = assertActiveAdmin(actor);
  if (authError) return { ok: false, error: authError };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("send_pending_reminders");

  if (error) return { ok: false, error: error.message };

  const result = data as {
    notifications_enabled?: boolean;
    sent_count?: number;
    flats_pending?: number;
  };

  revalidateNotificationPaths();

  if (!result.notifications_enabled) {
    return {
      ok: true,
      message:
        'Notifications are currently OFF in Settings. Nothing was sent.',
    };
  }

  return {
    ok: true,
    message: `Sent ${result.sent_count ?? 0} reminder(s) across ${result.flats_pending ?? 0} pending flat(s).`,
  };
}
