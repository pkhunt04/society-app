import { Suspense } from "react";
import { redirect } from "next/navigation";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ChangePasswordForm } from "@/features/auth/change-password-form";
import { LogoutButton } from "@/features/auth/logout-button";
import { requireActiveUser } from "@/lib/auth/session";

async function ChangePasswordGuard() {
  const auth = await requireActiveUser();

  if (!auth.mustChangePassword) {
    redirect(auth.role === "admin" ? "/admin" : "/member");
  }

  return (
    <div className="space-y-4">
      <ChangePasswordForm />
      <div className="border-t border-border pt-4">
        <LogoutButton className="w-full" variant="ghost" />
      </div>
    </div>
  );
}

export default function ChangePasswordPage() {
  return (
    <main className="flex min-h-screen flex-1 items-center justify-center bg-background px-4 py-12 text-foreground">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>Set a new password</CardTitle>
          <CardDescription>
            Please change your temporary password before continuing.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Suspense fallback={<p className="text-sm text-muted-foreground">Loading...</p>}>
            <ChangePasswordGuard />
          </Suspense>
        </CardContent>
      </Card>
    </main>
  );
}
