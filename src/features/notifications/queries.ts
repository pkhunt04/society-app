import "server-only";
import { createClient } from "@/lib/supabase/server";

export type NotificationItem = {
  id: string;
  type: string;
  title: string;
  body: string;
  link: string | null;
  readAt: string | null;
  createdAt: string;
};

export type AnnouncementItem = {
  id: string;
  title: string;
  body: string;
  status: "draft" | "published" | "archived";
  publishedAt: string | null;
  createdAt: string;
};

export type ReminderPreviewData = {
  notificationsEnabled: boolean;
  recipients: Array<{
    flatId: string;
    flatNumber: string;
    residentName: string;
    pending: string;
  }>;
};

export type JobRunItem = {
  jobName: string;
  runDateIst: string;
  startedAt: string;
  finishedAt: string | null;
  status: "running" | "success" | "failed";
  errorMessage: string | null;
};

export async function getUnreadNotificationCount(): Promise<number> {
  const supabase = await createClient();
  const { count } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .is("read_at", null);

  return count ?? 0;
}

export async function getMyNotifications(): Promise<NotificationItem[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("notifications")
    .select("id, type, title, body, link, read_at, created_at")
    .order("created_at", { ascending: false })
    .limit(100);

  return (data ?? []).map((n) => ({
    id: n.id,
    type: n.type,
    title: n.title,
    body: n.body,
    link: n.link,
    readAt: n.read_at ? String(n.read_at) : null,
    createdAt: String(n.created_at),
  }));
}

export async function getAdminAnnouncements(): Promise<AnnouncementItem[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("announcements")
    .select("id, title, body, status, published_at, created_at")
    .order("created_at", { ascending: false });

  return (data ?? []).map((a) => ({
    id: a.id,
    title: a.title,
    body: a.body,
    status:
      a.status === "published"
        ? "published"
        : a.status === "archived"
          ? "archived"
          : "draft",
    publishedAt: a.published_at ? String(a.published_at) : null,
    createdAt: String(a.created_at),
  }));
}

export async function getPublishedAnnouncements(): Promise<AnnouncementItem[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("announcements")
    .select("id, title, body, status, published_at, created_at")
    .eq("status", "published")
    .order("published_at", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(10);

  return (data ?? []).map((a) => ({
    id: a.id,
    title: a.title,
    body: a.body,
    status: "published" as const,
    publishedAt: a.published_at ? String(a.published_at) : null,
    createdAt: String(a.created_at),
  }));
}

export async function getPendingReminderPreview(): Promise<ReminderPreviewData> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_pending_reminder_preview");

  if (error || !data) {
    return { notificationsEnabled: false, recipients: [] };
  }

  const raw = data as {
    notifications_enabled?: boolean;
    recipients?: Array<{
      flat_id: string;
      flat_number: string;
      resident_name: string;
      pending: string | number;
    }>;
  };

  return {
    notificationsEnabled: Boolean(raw.notifications_enabled),
    recipients: (raw.recipients ?? []).map((r) => ({
      flatId: r.flat_id,
      flatNumber: r.flat_number,
      residentName: r.resident_name,
      pending: String(r.pending),
    })),
  };
}

export async function getLatestScheduledJobRuns(): Promise<JobRunItem[]> {
  const supabase = await createClient();
  const jobNames = ["generate_monthly_charges", "pending_reminders"];
  const results: JobRunItem[] = [];

  for (const jobName of jobNames) {
    const { data } = await supabase
      .from("scheduled_job_runs")
      .select("job_name, run_date_ist, started_at, finished_at, status, error_message")
      .eq("job_name", jobName)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (data) {
      results.push({
        jobName: data.job_name,
        runDateIst: String(data.run_date_ist),
        startedAt: String(data.started_at),
        finishedAt: data.finished_at ? String(data.finished_at) : null,
        status:
          data.status === "success"
            ? "success"
            : data.status === "failed"
              ? "failed"
              : "running",
        errorMessage: data.error_message,
      });
    }
  }

  return results;
}
