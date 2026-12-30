import { Suspense } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { requireMemberAccess } from "@/lib/auth/session";

async function MemberDashboardContent() {
  const auth = await requireMemberAccess();

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Member Dashboard
        </h1>
        <p className="text-sm text-muted-foreground">
          Welcome, {auth.fullName}
          {auth.currentFlatNumber ? ` (Flat ${auth.currentFlatNumber})` : ""}.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Overview</CardTitle>
          <CardDescription>
            Placeholder dashboard for Phase 2.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            Your payments, society expenses, and totals will appear here in
            later phases.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

export default function MemberDashboardPage() {
  return (
    <Suspense
      fallback={<p className="text-sm text-muted-foreground">Loading...</p>}
    >
      <MemberDashboardContent />
    </Suspense>
  );
}
