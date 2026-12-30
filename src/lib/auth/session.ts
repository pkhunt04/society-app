import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type UserRole = "admin" | "member";

export type AuthContext = {
  userId: string;
  fullName: string;
  role: UserRole;
  isActive: boolean;
  mustChangePassword: boolean;
  isCurrentResident: boolean;
  currentFlatNumber: string | null;
};

export const getAuthContext = cache(async (): Promise<AuthContext | null> => {
  const supabase = await createClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return null;
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("full_name, role, is_active, must_change_password")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || !profile) {
    return {
      userId: user.id,
      fullName: "",
      role: "member",
      isActive: false,
      mustChangePassword: false,
      isCurrentResident: false,
      currentFlatNumber: null,
    };
  }

  let isCurrentResident = false;
  let currentFlatNumber: string | null = null;

  if (profile.is_active) {
    const { data: residency } = await supabase
      .from("flat_residents")
      .select("flat_id")
      .eq("profile_id", user.id)
      .is("to_date", null)
      .maybeSingle();

    if (residency?.flat_id) {
      isCurrentResident = true;

      const { data: flat } = await supabase
        .from("flats")
        .select("flat_number")
        .eq("id", residency.flat_id)
        .eq("is_active", true)
        .maybeSingle();

      if (flat?.flat_number) {
        currentFlatNumber = flat.flat_number;
      } else {
        isCurrentResident = false;
      }
    }
  }

  return {
    userId: user.id,
    fullName: profile.full_name,
    role: profile.role === "admin" ? "admin" : "member",
    isActive: profile.is_active,
    mustChangePassword: Boolean(profile.must_change_password),
    isCurrentResident,
    currentFlatNumber,
  };
});

export async function requireActiveUser(): Promise<AuthContext> {
  const context = await getAuthContext();

  if (!context) {
    redirect("/login");
  }

  if (!context.isActive) {
    redirect("/api/auth/logout?reason=inactive");
  }

  return context;
}

export async function requireActiveReadyUser(): Promise<AuthContext> {
  const context = await requireActiveUser();

  if (context.mustChangePassword) {
    redirect("/change-password");
  }

  return context;
}

export async function requireAdmin(): Promise<AuthContext> {
  const context = await requireActiveReadyUser();

  if (context.role !== "admin") {
    redirect("/member");
  }

  return context;
}

export async function requireMemberAccess(): Promise<AuthContext> {
  const context = await requireActiveReadyUser();

  if (context.role === "member") {
    return context;
  }

  // Admins can switch to the member view only if they are also a current resident.
  if (context.role === "admin" && context.isCurrentResident) {
    return context;
  }

  redirect("/admin");
}
