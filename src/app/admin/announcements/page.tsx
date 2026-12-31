import { Suspense } from "react";
import { AnnouncementsAdminClient } from "@/features/notifications/announcements-admin-client";
import {
  getAdminAnnouncements,
  getLatestScheduledJobRuns,
  getPendingReminderPreview,
} from "@/features/notifications/queries";
import { requireAdmin } from "@/lib/auth/session";

async function AnnouncementsContent() {
  await requireAdmin();
  const [announcements, preview, jobRuns] = await Promise.all([
    getAdminAnnouncements(),
    getPendingReminderPreview(),
    getLatestScheduledJobRuns(),
  ]);

  return (
    <AnnouncementsAdminClient
      announcements={announcements}
      preview={preview}
      jobRuns={jobRuns}
    />
  );
}

export default function AdminAnnouncementsPage() {
  return (
    <Suspense
      fallback={<p className="text-sm text-muted-foreground">Loading...</p>}
    >
      <AnnouncementsContent />
    </Suspense>
  );
}
