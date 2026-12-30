"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { getAuthContext } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  assignResidentService,
  createFlatService,
  linkAdminSelfService,
  moveOutResidentService,
  resetMemberPasswordService,
  setFlatActiveService,
  updateFlatService,
  updateResidentService,
  type ActionResult,
  type AdminActor,
  type FlatsAdminRepo,
} from "./service";

async function getAdminActor(): Promise<AdminActor | null> {
  const auth = await getAuthContext();
  if (!auth) return null;
  return {
    userId: auth.userId,
    role: auth.role,
    isActive: auth.isActive,
    mustChangePassword: auth.mustChangePassword,
  };
}

function createSupabaseFlatsRepo(): FlatsAdminRepo {
  const admin = createAdminClient();

  return {
    async findFlatById(flatId) {
      const { data } = await admin
        .from("flats")
        .select("id, flat_number, monthly_amount, is_active")
        .eq("id", flatId)
        .maybeSingle();
      if (!data) return null;
      return {
        id: data.id,
        flat_number: data.flat_number,
        monthly_amount: String(data.monthly_amount),
        is_active: Boolean(data.is_active),
      };
    },

    async listAllFlatNumbers() {
      const { data } = await admin.from("flats").select("id, flat_number");
      return data ?? [];
    },

    async insertFlat(input) {
      const { data, error } = await admin
        .from("flats")
        .insert({
          flat_number: input.flatNumber,
          monthly_amount: input.monthlyAmount,
          is_active: true,
        })
        .select("id")
        .single();
      return {
        id: data?.id,
        errorCode: error?.code,
        errorMessage: error?.message,
      };
    },

    async updateFlat(flatId, input) {
      const { error } = await admin
        .from("flats")
        .update({
          flat_number: input.flatNumber,
          monthly_amount: input.monthlyAmount,
        })
        .eq("id", flatId);
      return { errorCode: error?.code, errorMessage: error?.message };
    },

    async setFlatActive(flatId, isActive) {
      const { error } = await admin
        .from("flats")
        .update({ is_active: isActive })
        .eq("id", flatId);
      return { errorMessage: error?.message };
    },

    async findCurrentResidency(flatId) {
      const { data } = await admin
        .from("flat_residents")
        .select("id, flat_id, profile_id, relation, from_date, to_date")
        .eq("flat_id", flatId)
        .is("to_date", null)
        .maybeSingle();
      if (!data) return null;
      return {
        id: data.id,
        flat_id: data.flat_id,
        profile_id: data.profile_id,
        relation: data.relation === "tenant" ? "tenant" : "owner",
        from_date: String(data.from_date),
        to_date: data.to_date ? String(data.to_date) : null,
      };
    },

    async findResidencyById(residencyId) {
      const { data } = await admin
        .from("flat_residents")
        .select("id, flat_id, profile_id, relation, from_date, to_date")
        .eq("id", residencyId)
        .maybeSingle();
      if (!data) return null;
      return {
        id: data.id,
        flat_id: data.flat_id,
        profile_id: data.profile_id,
        relation: data.relation === "tenant" ? "tenant" : "owner",
        from_date: String(data.from_date),
        to_date: data.to_date ? String(data.to_date) : null,
      };
    },

    async findProfileById(profileId) {
      const { data } = await admin
        .from("profiles")
        .select("id, role, is_active")
        .eq("id", profileId)
        .maybeSingle();
      if (!data) return null;
      return {
        id: data.id,
        role: data.role === "admin" ? "admin" : "member",
        is_active: Boolean(data.is_active),
      };
    },

    async createAuthUser(input) {
      const { data, error } = await admin.auth.admin.createUser({
        email: input.email,
        password: input.password,
        email_confirm: true,
      });
      return { userId: data.user?.id, errorMessage: error?.message };
    },

    async deleteAuthUser(userId) {
      const { error } = await admin.auth.admin.deleteUser(userId);
      if (error) {
        console.error("Failed to rollback Auth user after assign failure.");
      }
    },

    async assignResidentRecords(input) {
      const { error } = await admin.rpc("assign_resident_records", {
        p_user_id: input.userId,
        p_flat_id: input.flatId,
        p_full_name: input.fullName,
        p_mobile: input.mobile,
        p_email: input.email,
        p_relation: input.relation,
        p_from_date: input.fromDate,
      });
      return { errorCode: error?.code, errorMessage: error?.message };
    },

    async insertResidency(input) {
      const { error } = await admin.from("flat_residents").insert({
        flat_id: input.flatId,
        profile_id: input.profileId,
        relation: input.relation,
        from_date: input.fromDate,
        to_date: null,
      });
      return { errorCode: error?.code, errorMessage: error?.message };
    },

    async updateProfileDetails(profileId, data) {
      const { error } = await admin
        .from("profiles")
        .update({
          full_name: data.fullName,
          mobile: data.mobile,
          email: data.email,
        })
        .eq("id", profileId);
      return { errorMessage: error?.message };
    },

    async updateResidencyDetails(residencyId, data) {
      const { error } = await admin
        .from("flat_residents")
        .update({
          relation: data.relation,
          from_date: data.fromDate,
        })
        .eq("id", residencyId);
      return { errorMessage: error?.message };
    },

    async moveOutAndDisableMember(input) {
      const { error: residencyError } = await admin
        .from("flat_residents")
        .update({ to_date: input.toDate })
        .eq("id", input.residencyId);
      if (residencyError) {
        return { errorMessage: residencyError.message };
      }

      if (input.disableLogin) {
        const { error: profileError } = await admin
          .from("profiles")
          .update({ is_active: false })
          .eq("id", input.profileId);
        if (profileError) {
          return { errorMessage: profileError.message };
        }
      }

      return {};
    },

    async resetAuthPassword(userId, password) {
      const { error } = await admin.auth.admin.updateUserById(userId, {
        password,
      });
      return { errorMessage: error?.message };
    },

    async setMustChangePassword(profileId, value) {
      const { error } = await admin
        .from("profiles")
        .update({ must_change_password: value })
        .eq("id", profileId);
      return { errorMessage: error?.message };
    },

    async logPasswordResetAudit(input) {
      // Never log the password itself.
      const { error } = await admin.from("audit_log").insert({
        table_name: "profiles",
        record_id: input.profileId,
        action: "PASSWORD_RESET",
        actor_id: input.actorId,
        old_data: null,
        new_data: {
          event: "password_reset",
          must_change_password: true,
        },
      });
      return { errorMessage: error?.message };
    },

    generateInternalEmail() {
      return `member-${randomUUID()}@members.society.local`;
    },
  };
}

function revalidateFlatRoutes(flatId?: string) {
  revalidatePath("/admin");
  revalidatePath("/admin/flats");
  if (flatId) {
    revalidatePath(`/admin/flats/${flatId}`);
  }
}

export async function createFlatAction(
  _prev: ActionResult,
  formData: FormData,
): Promise<ActionResult> {
  const actor = await getAdminActor();
  const result = await createFlatService(actor, createSupabaseFlatsRepo(), {
    flatNumber: String(formData.get("flatNumber") ?? ""),
    monthlyAmount: String(formData.get("monthlyAmount") ?? ""),
  });
  if (result.ok) revalidateFlatRoutes(result.flatId);
  return result;
}

export async function updateFlatAction(
  _prev: ActionResult,
  formData: FormData,
): Promise<ActionResult> {
  const actor = await getAdminActor();
  const result = await updateFlatService(actor, createSupabaseFlatsRepo(), {
    flatId: String(formData.get("flatId") ?? ""),
    flatNumber: String(formData.get("flatNumber") ?? ""),
    monthlyAmount: String(formData.get("monthlyAmount") ?? ""),
  });
  if (result.ok) revalidateFlatRoutes(result.flatId);
  return result;
}

export async function setFlatActiveAction(input: {
  flatId: string;
  isActive: boolean;
}): Promise<ActionResult> {
  const actor = await getAdminActor();
  const result = await setFlatActiveService(
    actor,
    createSupabaseFlatsRepo(),
    input,
  );
  if (result.ok) revalidateFlatRoutes(result.flatId);
  return result;
}

export async function assignResidentAction(
  _prev: ActionResult,
  formData: FormData,
): Promise<ActionResult> {
  const actor = await getAdminActor();
  const result = await assignResidentService(actor, createSupabaseFlatsRepo(), {
    flatId: String(formData.get("flatId") ?? ""),
    fullName: String(formData.get("fullName") ?? ""),
    mobile: String(formData.get("mobile") ?? ""),
    email: String(formData.get("email") ?? ""),
    relation: String(formData.get("relation") ?? ""),
    fromDate: String(formData.get("fromDate") ?? ""),
    temporaryPassword: String(formData.get("temporaryPassword") ?? ""),
  });
  if (result.ok) revalidateFlatRoutes(result.flatId);
  return result;
}

export async function linkAdminSelfAction(
  _prev: ActionResult,
  formData: FormData,
): Promise<ActionResult> {
  const actor = await getAdminActor();
  const result = await linkAdminSelfService(actor, createSupabaseFlatsRepo(), {
    flatId: String(formData.get("flatId") ?? ""),
    relation: String(formData.get("relation") ?? ""),
    fromDate: String(formData.get("fromDate") ?? ""),
  });
  if (result.ok) revalidateFlatRoutes(result.flatId);
  return result;
}

export async function updateResidentAction(
  _prev: ActionResult,
  formData: FormData,
): Promise<ActionResult> {
  const actor = await getAdminActor();
  const result = await updateResidentService(actor, createSupabaseFlatsRepo(), {
    residencyId: String(formData.get("residencyId") ?? ""),
    fullName: String(formData.get("fullName") ?? ""),
    mobile: String(formData.get("mobile") ?? ""),
    email: String(formData.get("email") ?? ""),
    relation: String(formData.get("relation") ?? ""),
    fromDate: String(formData.get("fromDate") ?? ""),
  });
  if (result.ok) revalidateFlatRoutes(result.flatId);
  return result;
}

export async function moveOutResidentAction(input: {
  residencyId: string;
  toDate: string;
}): Promise<ActionResult> {
  const actor = await getAdminActor();
  const result = await moveOutResidentService(
    actor,
    createSupabaseFlatsRepo(),
    input,
  );
  if (result.ok) revalidateFlatRoutes(result.flatId);
  return result;
}

export async function resetMemberPasswordAction(
  _prev: ActionResult,
  formData: FormData,
): Promise<ActionResult> {
  const actor = await getAdminActor();
  const result = await resetMemberPasswordService(
    actor,
    createSupabaseFlatsRepo(),
    {
      flatId: String(formData.get("flatId") ?? ""),
      profileId: String(formData.get("profileId") ?? ""),
      temporaryPassword: String(formData.get("temporaryPassword") ?? ""),
    },
  );
  if (result.ok) revalidateFlatRoutes(result.flatId);
  return result;
}
