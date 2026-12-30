import {
  flatNumberComparisonKey,
  isValidIsoDate,
  validateFlatInput,
  validateMoveOutDate,
  validatePassword,
  validateRelation,
  validateResidentBaseInput,
  type ResidentRelation,
} from "./validation";

export type ActionResult = {
  ok: boolean;
  error?: string;
  message?: string;
  flatId?: string;
};

export type AdminActor = {
  userId: string;
  role: "admin" | "member";
  isActive: boolean;
  mustChangePassword: boolean;
};

export type FlatRecord = {
  id: string;
  flat_number: string;
  monthly_amount: string;
  is_active: boolean;
};

export type ResidencyRecord = {
  id: string;
  flat_id: string;
  profile_id: string;
  relation: ResidentRelation;
  from_date: string;
  to_date: string | null;
};

export type ProfileRecord = {
  id: string;
  role: "admin" | "member";
  is_active: boolean;
};

export interface FlatsAdminRepo {
  findFlatById(flatId: string): Promise<FlatRecord | null>;
  listAllFlatNumbers(): Promise<Array<{ id: string; flat_number: string }>>;
  insertFlat(data: {
    flatNumber: string;
    monthlyAmount: string;
  }): Promise<{ id?: string; errorCode?: string; errorMessage?: string }>;
  updateFlat(
    flatId: string,
    data: { flatNumber: string; monthlyAmount: string },
  ): Promise<{ errorCode?: string; errorMessage?: string }>;
  setFlatActive(
    flatId: string,
    isActive: boolean,
  ): Promise<{ errorMessage?: string }>;
  findCurrentResidency(flatId: string): Promise<ResidencyRecord | null>;
  findResidencyById(residencyId: string): Promise<ResidencyRecord | null>;
  findProfileById(profileId: string): Promise<ProfileRecord | null>;
  createAuthUser(input: {
    email: string;
    password: string;
  }): Promise<{ userId?: string; errorMessage?: string }>;
  deleteAuthUser(userId: string): Promise<void>;
  assignResidentRecords(input: {
    userId: string;
    flatId: string;
    fullName: string;
    mobile: string;
    email: string | null;
    relation: ResidentRelation;
    fromDate: string;
  }): Promise<{ errorCode?: string; errorMessage?: string }>;
  insertResidency(input: {
    flatId: string;
    profileId: string;
    relation: ResidentRelation;
    fromDate: string;
  }): Promise<{ errorCode?: string; errorMessage?: string }>;
  updateProfileDetails(
    profileId: string,
    data: { fullName: string; mobile: string; email: string | null },
  ): Promise<{ errorMessage?: string }>;
  updateResidencyDetails(
    residencyId: string,
    data: { relation: ResidentRelation; fromDate: string },
  ): Promise<{ errorMessage?: string }>;
  moveOutAndDisableMember(input: {
    residencyId: string;
    profileId: string;
    toDate: string;
    disableLogin: boolean;
  }): Promise<{ errorMessage?: string }>;
  resetAuthPassword(
    userId: string,
    password: string,
  ): Promise<{ errorMessage?: string }>;
  setMustChangePassword(
    profileId: string,
    value: boolean,
  ): Promise<{ errorMessage?: string }>;
  logPasswordResetAudit(input: {
    actorId: string;
    profileId: string;
  }): Promise<{ errorMessage?: string }>;
  generateInternalEmail(): string;
}

const UNAUTHORIZED_ERROR = "Only an active admin can perform this action.";
const DUPLICATE_FLAT_ERROR = "A flat with this flat number already exists.";
const FLAT_OCCUPIED_ERROR = "This flat already has a current resident.";

function requireActiveAdmin(actor: AdminActor | null): string | null {
  if (
    !actor ||
    actor.role !== "admin" ||
    !actor.isActive ||
    actor.mustChangePassword
  ) {
    return UNAUTHORIZED_ERROR;
  }
  return null;
}

export async function createFlatService(
  actor: AdminActor | null,
  repo: FlatsAdminRepo,
  input: { flatNumber: string; monthlyAmount: string },
): Promise<ActionResult> {
  const authError = requireActiveAdmin(actor);
  if (authError) return { ok: false, error: authError };

  const validated = validateFlatInput(input);
  if (!validated.ok) return { ok: false, error: validated.error };

  const targetKey = flatNumberComparisonKey(validated.data.flatNumber);
  const existing = await repo.listAllFlatNumbers();
  if (existing.some((f) => flatNumberComparisonKey(f.flat_number) === targetKey)) {
    return { ok: false, error: DUPLICATE_FLAT_ERROR };
  }

  const inserted = await repo.insertFlat(validated.data);
  if (inserted.errorCode === "23505") {
    return { ok: false, error: DUPLICATE_FLAT_ERROR };
  }
  if (inserted.errorMessage || !inserted.id) {
    return { ok: false, error: inserted.errorMessage ?? "Could not add flat." };
  }

  return { ok: true, flatId: inserted.id, message: "Flat added." };
}

export async function updateFlatService(
  actor: AdminActor | null,
  repo: FlatsAdminRepo,
  input: { flatId: string; flatNumber: string; monthlyAmount: string },
): Promise<ActionResult> {
  const authError = requireActiveAdmin(actor);
  if (authError) return { ok: false, error: authError };

  const flat = await repo.findFlatById(input.flatId);
  if (!flat) return { ok: false, error: "Flat not found." };

  const validated = validateFlatInput(input);
  if (!validated.ok) return { ok: false, error: validated.error };

  const targetKey = flatNumberComparisonKey(validated.data.flatNumber);
  const existing = await repo.listAllFlatNumbers();
  if (
    existing.some(
      (f) =>
        f.id !== input.flatId &&
        flatNumberComparisonKey(f.flat_number) === targetKey,
    )
  ) {
    return { ok: false, error: DUPLICATE_FLAT_ERROR };
  }

  const updated = await repo.updateFlat(input.flatId, validated.data);
  if (updated.errorCode === "23505") {
    return { ok: false, error: DUPLICATE_FLAT_ERROR };
  }
  if (updated.errorMessage) {
    return { ok: false, error: updated.errorMessage };
  }

  return { ok: true, flatId: input.flatId, message: "Flat updated." };
}

export async function setFlatActiveService(
  actor: AdminActor | null,
  repo: FlatsAdminRepo,
  input: { flatId: string; isActive: boolean },
): Promise<ActionResult> {
  const authError = requireActiveAdmin(actor);
  if (authError) return { ok: false, error: authError };

  const flat = await repo.findFlatById(input.flatId);
  if (!flat) return { ok: false, error: "Flat not found." };

  const result = await repo.setFlatActive(input.flatId, input.isActive);
  if (result.errorMessage) {
    return { ok: false, error: result.errorMessage };
  }

  return {
    ok: true,
    flatId: input.flatId,
    message: input.isActive ? "Flat reactivated." : "Flat deactivated.",
  };
}

export async function assignResidentService(
  actor: AdminActor | null,
  repo: FlatsAdminRepo,
  input: {
    flatId: string;
    fullName: string;
    mobile: string;
    email: string;
    relation: string;
    fromDate: string;
    temporaryPassword: string;
  },
): Promise<ActionResult> {
  const authError = requireActiveAdmin(actor);
  if (authError) return { ok: false, error: authError };

  const base = validateResidentBaseInput(input);
  if (!base.ok) return { ok: false, error: base.error };

  const passwordError = validatePassword(input.temporaryPassword);
  if (passwordError) return { ok: false, error: passwordError };

  const flat = await repo.findFlatById(input.flatId);
  if (!flat) return { ok: false, error: "Flat not found." };
  if (!flat.is_active) {
    return { ok: false, error: "Reactivate this flat before assigning a resident." };
  }

  const current = await repo.findCurrentResidency(input.flatId);
  if (current) {
    return { ok: false, error: FLAT_OCCUPIED_ERROR };
  }

  const authCreated = await repo.createAuthUser({
    email: repo.generateInternalEmail(),
    password: input.temporaryPassword,
  });

  if (authCreated.errorMessage || !authCreated.userId) {
    return {
      ok: false,
      error: authCreated.errorMessage ?? "Could not create resident login.",
    };
  }

  const userId = authCreated.userId;

  const assigned = await repo.assignResidentRecords({
    userId,
    flatId: input.flatId,
    ...base.data,
  });

  if (assigned.errorCode || assigned.errorMessage) {
    // Undo login creation so no half-created record remains.
    await repo.deleteAuthUser(userId);
    if (assigned.errorCode === "23505") {
      return { ok: false, error: FLAT_OCCUPIED_ERROR };
    }
    return {
      ok: false,
      error: assigned.errorMessage ?? "Could not save resident record.",
    };
  }

  return {
    ok: true,
    flatId: input.flatId,
    message: "Resident assigned. They must change their password on first login.",
  };
}

export async function linkAdminSelfService(
  actor: AdminActor | null,
  repo: FlatsAdminRepo,
  input: { flatId: string; relation: string; fromDate: string },
): Promise<ActionResult> {
  const authError = requireActiveAdmin(actor);
  if (authError || !actor) return { ok: false, error: authError ?? UNAUTHORIZED_ERROR };

  const relation = validateRelation(input.relation);
  if (!relation) return { ok: false, error: "Select owner or tenant." };

  const fromDate = input.fromDate.trim();
  if (!isValidIsoDate(fromDate)) {
    return { ok: false, error: "Enter a valid move-in date." };
  }

  const flat = await repo.findFlatById(input.flatId);
  if (!flat) return { ok: false, error: "Flat not found." };
  if (!flat.is_active) {
    return { ok: false, error: "Reactivate this flat before linking your account." };
  }

  const current = await repo.findCurrentResidency(input.flatId);
  if (current) {
    return { ok: false, error: FLAT_OCCUPIED_ERROR };
  }

  const inserted = await repo.insertResidency({
    flatId: input.flatId,
    profileId: actor.userId,
    relation,
    fromDate,
  });

  if (inserted.errorCode === "23505") {
    return { ok: false, error: FLAT_OCCUPIED_ERROR };
  }
  if (inserted.errorMessage) {
    return { ok: false, error: inserted.errorMessage };
  }

  return {
    ok: true,
    flatId: input.flatId,
    message: "Your admin account is now linked to this flat.",
  };
}

export async function updateResidentService(
  actor: AdminActor | null,
  repo: FlatsAdminRepo,
  input: {
    residencyId: string;
    fullName: string;
    mobile: string;
    email: string;
    relation: string;
    fromDate: string;
  },
): Promise<ActionResult> {
  const authError = requireActiveAdmin(actor);
  if (authError) return { ok: false, error: authError };

  const residency = await repo.findResidencyById(input.residencyId);
  if (!residency) return { ok: false, error: "Resident record not found." };

  const base = validateResidentBaseInput(input);
  if (!base.ok) return { ok: false, error: base.error };

  if (residency.to_date && residency.to_date < base.data.fromDate) {
    return {
      ok: false,
      error: "Move-in date cannot be after the move-out date.",
    };
  }

  const profileUpdated = await repo.updateProfileDetails(residency.profile_id, {
    fullName: base.data.fullName,
    mobile: base.data.mobile,
    email: base.data.email,
  });
  if (profileUpdated.errorMessage) {
    return { ok: false, error: profileUpdated.errorMessage };
  }

  const residencyUpdated = await repo.updateResidencyDetails(residency.id, {
    relation: base.data.relation,
    fromDate: base.data.fromDate,
  });
  if (residencyUpdated.errorMessage) {
    return { ok: false, error: residencyUpdated.errorMessage };
  }

  return { ok: true, flatId: residency.flat_id, message: "Resident details updated." };
}

export async function moveOutResidentService(
  actor: AdminActor | null,
  repo: FlatsAdminRepo,
  input: { residencyId: string; toDate: string },
): Promise<ActionResult> {
  const authError = requireActiveAdmin(actor);
  if (authError) return { ok: false, error: authError };

  const residency = await repo.findResidencyById(input.residencyId);
  if (!residency) return { ok: false, error: "Resident record not found." };
  if (residency.to_date) {
    return { ok: false, error: "This resident has already moved out." };
  }

  const dateResult = validateMoveOutDate(residency.from_date, input.toDate);
  if (!dateResult.ok) return { ok: false, error: dateResult.error };

  const profile = await repo.findProfileById(residency.profile_id);
  const disableLogin = profile?.role === "member";

  const result = await repo.moveOutAndDisableMember({
    residencyId: residency.id,
    profileId: residency.profile_id,
    toDate: dateResult.toDate,
    disableLogin,
  });
  if (result.errorMessage) {
    return { ok: false, error: result.errorMessage };
  }

  return {
    ok: true,
    flatId: residency.flat_id,
    message: disableLogin
      ? "Resident moved out and login disabled."
      : "Resident moved out. Your admin login remains active.",
  };
}

export async function resetMemberPasswordService(
  actor: AdminActor | null,
  repo: FlatsAdminRepo,
  input: { flatId: string; profileId: string; temporaryPassword: string },
): Promise<ActionResult> {
  const authError = requireActiveAdmin(actor);
  if (authError || !actor) return { ok: false, error: authError ?? UNAUTHORIZED_ERROR };

  const passwordError = validatePassword(input.temporaryPassword);
  if (passwordError) return { ok: false, error: passwordError };

  const profile = await repo.findProfileById(input.profileId);
  if (!profile) return { ok: false, error: "Resident profile not found." };
  if (profile.role !== "member") {
    return { ok: false, error: "Only member passwords can be reset here." };
  }

  const updatedAuth = await repo.resetAuthPassword(
    input.profileId,
    input.temporaryPassword,
  );
  if (updatedAuth.errorMessage) {
    return { ok: false, error: updatedAuth.errorMessage };
  }

  const flagResult = await repo.setMustChangePassword(input.profileId, true);
  if (flagResult.errorMessage) {
    return { ok: false, error: flagResult.errorMessage };
  }

  const auditResult = await repo.logPasswordResetAudit({
    actorId: actor.userId,
    profileId: input.profileId,
  });
  if (auditResult.errorMessage) {
    return { ok: false, error: auditResult.errorMessage };
  }

  return {
    ok: true,
    flatId: input.flatId,
    message: "Password reset. Member must change it on next login.",
  };
}
