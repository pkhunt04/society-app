import { connection } from "next/server";
import { Suspense } from "react";

async function isSupabaseConnected(): Promise<boolean> {
  await connection();

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const publishableKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

  let hasMissingEnv = false;

  if (!url) {
    console.error(
      "Missing required environment variable: NEXT_PUBLIC_SUPABASE_URL",
    );
    hasMissingEnv = true;
  }

  if (!publishableKey) {
    console.error(
      "Missing required environment variable: NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    );
    hasMissingEnv = true;
  }

  if (hasMissingEnv || !url || !publishableKey) {
    return false;
  }

  try {
    const healthUrl = new URL("/auth/v1/health", url);
    if (healthUrl.protocol !== "https:" && healthUrl.protocol !== "http:") {
      console.error(
        "Invalid protocol in environment variable: NEXT_PUBLIC_SUPABASE_URL",
      );
      return false;
    }

    const response = await fetch(healthUrl, {
      method: "GET",
      headers: {
        apikey: publishableKey,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) {
      console.error(
        `Supabase health check failed with status ${response.status}.`,
      );
      return false;
    }

    return true;
  } catch {
    console.error("Supabase health check request failed.");
    return false;
  }
}

async function HealthStatus() {
  const connected = await isSupabaseConnected();

  return (
    <p className="text-xl font-medium">
      {connected ? "Connected" : "Not connected"}
    </p>
  );
}

export default function HealthPage() {
  return (
    <main className="flex min-h-screen flex-1 items-center justify-center bg-background px-6 py-12 text-foreground">
      <Suspense fallback={null}>
        <HealthStatus />
      </Suspense>
    </main>
  );
}
