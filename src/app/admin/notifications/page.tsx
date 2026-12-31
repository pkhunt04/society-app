import { Suspense } from "react";
import { NotificationsClient } from "@/features/notifications/notifications-client";
import { getMyNotifications } from "@/features/notifications/queries";
import { requireAdmin } from "@/lib/auth/session";

async function AdminNotificationsContent() {
  await requireAdmin();
  const items = await getMyNotifications();
  return <NotificationsClient items={items} />;
}

export default function AdminNotificationsPage() {
  return (
    <Suspense
      fallback={<p className="text-sm text-muted-foreground">Loading...</p>}
    >
      <AdminNotificationsContent />
    </Suspense>
  );
}
