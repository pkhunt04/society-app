"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  clearIdentifierFailures,
  isLoginLocked,
  recordFailedLogin,
} from "@/lib/auth/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type AuthActionState = {
  error: string | null;
};

const INVALID_CREDENTIALS_ERROR = "Invalid flat number/email or password.";
const RATE_LIMITED_ERROR =
  "Too many failed attempts. Please wait 15 minutes and try again.";
const INACTIVE_ACCOUNT_ERROR =
  "Your account is inactive. Please contact the society admin.";
const MIN_PASSWORD_LENGTH = 8;

async function getClientIp(): Promise<string | null> {
  const headerStore = await headers();
  const forwarded = headerStore.get("x-forwarded-for");

  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }

  const realIp = headerStore.get("x-real-ip")?.trim();
  return realIp || null;
}

function escapeIlikePattern(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_");
}

async function resolveResidentEmailByFlatNumber(
  rawFlatNumber: string,
): Promise<string | null> {
  const normalized = rawFlatNumber.trim().toLowerCase();
  if (!normalized) {
    return null;
  }

  const admin = createAdminClient();

  const { data: flats, error: flatError } = await admin
    .from("flats")
    .select("id, flat_number")
    .eq("is_active", true)
    .ilike("flat_number", escapeIlikePattern(normalized))
    .limit(5);

  if (flatError || !flats) {
    return null;
  }

  const flat = flats.find(
    (item) => item.flat_number.trim().toLowerCase() === normalized,
  );
  if (!flat) {
    return null;
  }

  const { data: residency, error: residencyError } = await admin
    .from("flat_residents")
    .select("profile_id")
    .eq("flat_id", flat.id)
    .is("to_date", null)
    .maybeSingle();

  if (residencyError || !residency?.profile_id) {
    return null;
  }

  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("id, is_active")
    .eq("id", residency.profile_id)
    .maybeSingle();

  if (profileError || !profile || !profile.is_active) {
    return null;
  }

  const { data: authUser, error: authUserError } =
    await admin.auth.admin.getUserById(profile.id);

  if (authUserError || !authUser.user?.email) {
    return null;
  }

  return authUser.user.email;
}

export async function loginAction(
  _previousState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const identifier = String(formData.get("identifier") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  if (!identifier || !password) {
    return { error: "Please enter your flat number or email and password." };
  }

  const normalizedIdentifier = identifier.toLowerCase();
  const clientIp = await getClientIp();

  if (await isLoginLocked(normalizedIdentifier, clientIp)) {
    return { error: RATE_LIMITED_ERROR };
  }

  const isEmailLogin = normalizedIdentifier.includes("@");
  let loginEmail: string | null = null;

  if (isEmailLogin) {
    loginEmail = normalizedIdentifier;
  } else {
    loginEmail = await resolveResidentEmailByFlatNumber(identifier);
  }

  if (!loginEmail) {
    await recordFailedLogin(normalizedIdentifier, clientIp);
    return { error: INVALID_CREDENTIALS_ERROR };
  }

  const supabase = await createClient();
  const { data: signInData, error: signInError } =
    await supabase.auth.signInWithPassword({
      email: loginEmail,
      password,
    });

  if (signInError || !signInData.user) {
    await recordFailedLogin(normalizedIdentifier, clientIp);
    return { error: INVALID_CREDENTIALS_ERROR };
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role, is_active, must_change_password")
    .eq("id", signInData.user.id)
    .maybeSingle();

  if (profileError || !profile) {
    await supabase.auth.signOut();
    await recordFailedLogin(normalizedIdentifier, clientIp);
    return { error: INVALID_CREDENTIALS_ERROR };
  }

  // Admins log in with email; members log in with flat number.
  if (isEmailLogin && profile.role !== "admin") {
    await supabase.auth.signOut();
    await recordFailedLogin(normalizedIdentifier, clientIp);
    return { error: INVALID_CREDENTIALS_ERROR };
  }

  if (!profile.is_active) {
    await supabase.auth.signOut();
    return { error: INACTIVE_ACCOUNT_ERROR };
  }

  await clearIdentifierFailures(normalizedIdentifier);

  if (profile.must_change_password) {
    redirect("/change-password");
  }

  if (profile.role === "admin") {
    redirect("/admin");
  }

  redirect("/member");
}

export async function changePasswordAction(
  _previousState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const newPassword = String(formData.get("newPassword") ?? "");
  const confirmPassword = String(formData.get("confirmPassword") ?? "");

  if (newPassword.length < MIN_PASSWORD_LENGTH) {
    return {
      error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`,
    };
  }

  if (newPassword !== confirmPassword) {
    return { error: "Passwords do not match." };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    redirect("/login");
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role, is_active")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || !profile || !profile.is_active) {
    await supabase.auth.signOut();
    redirect("/login?error=inactive");
  }

  const { error: updatePasswordError } = await supabase.auth.updateUser({
    password: newPassword,
  });

  if (updatePasswordError) {
    return { error: "Could not update password. Please try a different password." };
  }

  // Clear must_change_password only from server code using the secret key.
  const admin = createAdminClient();
  const { error: updateFlagError } = await admin
    .from("profiles")
    .update({ must_change_password: false })
    .eq("id", user.id);

  if (updateFlagError) {
    console.error("Failed to clear must_change_password flag.");
    return {
      error: "Password updated, but setup could not be finalized. Please try again.",
    };
  }

  if (profile.role === "admin") {
    redirect("/admin");
  }

  redirect("/member");
}

export async function logoutAction(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
