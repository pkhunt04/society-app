import { Suspense } from "react";
import { redirect } from "next/navigation";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { LoginForm } from "@/features/auth/login-form";
import { getAuthContext } from "@/lib/auth/session";

type LoginPageProps = {
  searchParams: Promise<{ error?: string }>;
};

async function LoginContent({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const auth = await getAuthContext();

  if (auth && auth.isActive) {
    if (auth.mustChangePassword) {
      redirect("/change-password");
    }
    redirect(auth.role === "admin" ? "/admin" : "/member");
  }

  const initialMessage =
    params.error === "inactive"
      ? "Your account is inactive. Please contact the society admin."
      : null;

  return <LoginForm initialMessage={initialMessage} />;
}

export default function LoginPage({ searchParams }: LoginPageProps) {
  return (
    <main className="flex min-h-screen flex-1 items-center justify-center bg-background px-4 py-12 text-foreground">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>Sign in</CardTitle>
          <CardDescription>
            Admins use email. Residents use flat number.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Suspense fallback={<p className="text-sm text-muted-foreground">Loading...</p>}>
            <LoginContent searchParams={searchParams} />
          </Suspense>
        </CardContent>
      </Card>
    </main>
  );
}
