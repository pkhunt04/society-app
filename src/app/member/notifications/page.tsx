import { Suspense } from "react";
import { NotificationsClient } from "@/features/notifications/notifications-client";
import { getMyNotifications } from "@/features/notifications/queries";
import { requireMemberAccess } from "@/lib/auth/session";

async function MemberNotificationsContent() {
  await requireMemberAccess();
  const items = await getMyNotifications();
  return <NotificationsClient items={items} />;
}

export default function MemberNotificationsPage() {
  return (
    <Suspense
      fallback={<p className="text-sm text-muted-foreground">Loading...</p>}
    >
      <MemberNotificationsContent />
    </Suspense>
  );
}
