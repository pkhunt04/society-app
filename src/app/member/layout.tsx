import { Suspense } from "react";
import { MemberShell } from "@/components/member-shell";
import { requireMemberAccess } from "@/lib/auth/session";

async function MemberLayoutGuard({
  children,
}: {
  children: React.ReactNode;
}) {
  const auth = await requireMemberAccess();

  return (
    <MemberShell
      fullName={auth.fullName}
      flatNumber={auth.currentFlatNumber}
      isAdmin={auth.role === "admin"}
    >
      {children}
    </MemberShell>
  );
}

export default function MemberLayout({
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
      <MemberLayoutGuard>{children}</MemberLayoutGuard>
    </Suspense>
  );
}
