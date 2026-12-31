import { Suspense } from "react";
import { AdminShell } from "@/components/admin-shell";
import { getUnreadNotificationCount } from "@/features/notifications/queries";
import { requireAdmin } from "@/lib/auth/session";

async function AdminLayoutGuard({ children }: { children: React.ReactNode }) {
  const auth = await requireAdmin();
  const unreadCount = await getUnreadNotificationCount();

  return (
    <AdminShell
      fullName={auth.fullName}
      canSwitchToMember={auth.isCurrentResident}
      unreadCount={unreadCount}
    >
      {children}
    </AdminShell>
  );
}

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center p-6 text-sm text-muted-foreground">
          Loading...
        </div>
      }
    >
      <AdminLayoutGuard>{children}</AdminLayoutGuard>
    </Suspense>
  );
}
