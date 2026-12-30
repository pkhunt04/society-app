import "server-only";
import { createHash } from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";

const MAX_IDENTIFIER_ATTEMPTS = 5;
const MAX_IP_ATTEMPTS = 20;
const WINDOW_MS = 15 * 60 * 1000;
const LOCK_DURATION_MS = 15 * 60 * 1000;

type LoginAttemptRow = {
  key: string;
  failed_count: number;
  window_started_at: string;
  locked_until: string | null;
};

function hashKey(prefix: "id" | "ip", value: string): string {
  return createHash("sha256")
    .update(`${prefix}:${value.trim().toLowerCase()}`)
    .digest("hex");
}

function buildKeyTargets(
  identifier: string,
  clientIp: string | null,
): Array<{ key: string; maxAttempts: number }> {
  const targets = [
    { key: hashKey("id", identifier), maxAttempts: MAX_IDENTIFIER_ATTEMPTS },
  ];

  if (clientIp) {
    targets.push({ key: hashKey("ip", clientIp), maxAttempts: MAX_IP_ATTEMPTS });
  }

  return targets;
}

export async function isLoginLocked(
  identifier: string,
  clientIp: string | null,
): Promise<boolean> {
  const admin = createAdminClient();
  const keys = buildKeyTargets(identifier, clientIp).map((item) => item.key);

  const { data, error } = await admin
    .from("login_attempts")
    .select("key, locked_until")
    .in("key", keys);

  if (error || !data) {
    if (error) {
      console.error("Failed to check login rate limit.");
    }
    return false;
  }

  const now = Date.now();
  return data.some(
    (row) => row.locked_until && new Date(row.locked_until).getTime() > now,
  );
}

export async function recordFailedLogin(
  identifier: string,
  clientIp: string | null,
): Promise<void> {
  const admin = createAdminClient();
  const targets = buildKeyTargets(identifier, clientIp);
  const keys = targets.map((item) => item.key);
  const now = Date.now();

  const { data } = await admin
    .from("login_attempts")
    .select("key, failed_count, window_started_at, locked_until")
    .in("key", keys);

  const existingByKey = new Map<string, LoginAttemptRow>(
    (data ?? []).map((row) => [row.key, row]),
  );

  for (const target of targets) {
    const existing = existingByKey.get(target.key);
    const windowExpired =
      !existing ||
      now - new Date(existing.window_started_at).getTime() > WINDOW_MS;

    const nextCount = windowExpired ? 1 : existing.failed_count + 1;
    const windowStartedAt = windowExpired
      ? new Date(now).toISOString()
      : existing.window_started_at;
    const lockedUntil =
      nextCount >= target.maxAttempts
        ? new Date(now + LOCK_DURATION_MS).toISOString()
        : null;

    await admin.from("login_attempts").upsert({
      key: target.key,
      failed_count: nextCount,
      window_started_at: windowStartedAt,
      locked_until: lockedUntil,
    });
  }
}

export async function clearIdentifierFailures(
  identifier: string,
): Promise<void> {
  const admin = createAdminClient();
  await admin.from("login_attempts").delete().eq("key", hashKey("id", identifier));
}
