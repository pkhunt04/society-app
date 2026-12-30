import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";

const require = createRequire(import.meta.url);
const outDir = mkdtempSync(path.join(os.tmpdir(), "society-app-phase3-tests-"));

execFileSync(
  path.join(process.cwd(), "node_modules", ".bin", "tsc"),
  [
    "src/lib/money.ts",
    "src/features/flats/validation.ts",
    "src/features/flats/service.ts",
    "--outDir",
    outDir,
    "--module",
    "commonjs",
    "--moduleResolution",
    "node",
    "--target",
    "ES2022",
    "--strict",
    "--skipLibCheck",
  ],
  { stdio: "inherit" },
);

const { parsePositiveMoney, formatInr } = require(path.join(outDir, "lib/money.js"));
const {
  createFlatService,
  updateFlatService,
  setFlatActiveService,
  assignResidentService,
  linkAdminSelfService,
  updateResidentService,
  moveOutResidentService,
  resetMemberPasswordService,
} = require(path.join(outDir, "features/flats/service.js"));

after(() => {
  rmSync(outDir, { recursive: true, force: true });
});

function createFakeRepo(overrides = {}) {
  const state = {
    flats: [],
    profiles: [
      { id: "admin-1", role: "admin", is_active: true },
    ],
    residencies: [],
    authUsers: new Map([["admin-1", { email: "admin@example.com", password: "secret" }]]),
    deletedAuthUsers: [],
    auditLogs: [],
    nextId: 1,
    assignError: null,
  };

  const repo = {
    state,
    async findFlatById(flatId) {
      return state.flats.find((f) => f.id === flatId) ?? null;
    },
    async listAllFlatNumbers() {
      return state.flats.map((f) => ({ id: f.id, flat_number: f.flat_number }));
    },
    async insertFlat(data) {
      const key = data.flatNumber.trim().toLowerCase();
      if (state.flats.some((f) => f.flat_number.trim().toLowerCase() === key)) {
        return { errorCode: "23505", errorMessage: "duplicate" };
      }
      const id = `flat-${state.nextId++}`;
      state.flats.push({
        id,
        flat_number: data.flatNumber,
        monthly_amount: data.monthlyAmount,
        is_active: true,
      });
      return { id };
    },
    async updateFlat(flatId, data) {
      const flat = state.flats.find((f) => f.id === flatId);
      if (!flat) return { errorMessage: "not found" };
      flat.flat_number = data.flatNumber;
      flat.monthly_amount = data.monthlyAmount;
      return {};
    },
    async setFlatActive(flatId, isActive) {
      const flat = state.flats.find((f) => f.id === flatId);
      if (!flat) return { errorMessage: "not found" };
      flat.is_active = isActive;
      return {};
    },
    async findCurrentResidency(flatId) {
      return (
        state.residencies.find((r) => r.flat_id === flatId && r.to_date === null) ??
        null
      );
    },
    async findResidencyById(residencyId) {
      return state.residencies.find((r) => r.id === residencyId) ?? null;
    },
    async findProfileById(profileId) {
      return state.profiles.find((p) => p.id === profileId) ?? null;
    },
    async createAuthUser(input) {
      const userId = `user-${state.nextId++}`;
      state.authUsers.set(userId, { email: input.email, password: input.password });
      return { userId };
    },
    async deleteAuthUser(userId) {
      state.deletedAuthUsers.push(userId);
      state.authUsers.delete(userId);
    },
    async assignResidentRecords(input) {
      if (state.assignError) {
        return state.assignError;
      }
      const existing = state.residencies.find(
        (r) => r.flat_id === input.flatId && r.to_date === null,
      );
      if (existing) {
        return { errorCode: "23505", errorMessage: "occupied" };
      }
      state.profiles.push({
        id: input.userId,
        role: "member",
        is_active: true,
        must_change_password: true,
      });
      state.residencies.push({
        id: `res-${state.nextId++}`,
        flat_id: input.flatId,
        profile_id: input.userId,
        relation: input.relation,
        from_date: input.fromDate,
        to_date: null,
      });
      return {};
    },
    async insertResidency(input) {
      const existing = state.residencies.find(
        (r) => r.flat_id === input.flatId && r.to_date === null,
      );
      if (existing) {
        return { errorCode: "23505", errorMessage: "occupied" };
      }
      state.residencies.push({
        id: `res-${state.nextId++}`,
        flat_id: input.flatId,
        profile_id: input.profileId,
        relation: input.relation,
        from_date: input.fromDate,
        to_date: null,
      });
      return {};
    },
    async updateProfileDetails() {
      return {};
    },
    async updateResidencyDetails(residencyId, data) {
      const row = state.residencies.find((r) => r.id === residencyId);
      if (!row) return { errorMessage: "not found" };
      row.relation = data.relation;
      row.from_date = data.fromDate;
      return {};
    },
    async moveOutAndDisableMember(input) {
      const row = state.residencies.find((r) => r.id === input.residencyId);
      if (!row) return { errorMessage: "not found" };
      row.to_date = input.toDate;
      if (input.disableLogin) {
        const profile = state.profiles.find((p) => p.id === input.profileId);
        if (profile) profile.is_active = false;
      }
      return {};
    },
    async resetAuthPassword(userId, password) {
      const user = state.authUsers.get(userId);
      if (!user) return { errorMessage: "not found" };
      user.password = password;
      return {};
    },
    async setMustChangePassword(profileId, value) {
      const profile = state.profiles.find((p) => p.id === profileId);
      if (!profile) return { errorMessage: "not found" };
      profile.must_change_password = value;
      return {};
    },
    async logPasswordResetAudit(input) {
      state.auditLogs.push({
        action: "PASSWORD_RESET",
        actor_id: input.actorId,
        record_id: input.profileId,
        new_data: { event: "password_reset", must_change_password: true },
      });
      return {};
    },
    generateInternalEmail() {
      return `member-${state.nextId}@members.society.local`;
    },
    ...overrides,
  };

  return repo;
}

const adminActor = {
  userId: "admin-1",
  role: "admin",
  isActive: true,
  mustChangePassword: false,
};

const memberActor = {
  userId: "member-1",
  role: "member",
  isActive: true,
  mustChangePassword: false,
};

describe("money helpers", () => {
  it("validates positive amounts without floating point math", () => {
    assert.equal(parsePositiveMoney("1250"), "1250.00");
    assert.equal(parsePositiveMoney("999.5"), "999.50");
    assert.equal(parsePositiveMoney("0"), null);
    assert.equal(parsePositiveMoney("-50"), null);
    assert.equal(parsePositiveMoney("10.123"), null);
    assert.equal(formatInr("123456.50"), "₹1,23,456.50");
  });
});

describe("duplicate flat numbers", () => {
  it("rejects duplicate flat numbers ignoring case and spaces", async () => {
    const repo = createFakeRepo();

    const first = await createFlatService(adminActor, repo, {
      flatNumber: "A-101",
      monthlyAmount: "1500",
    });
    assert.equal(first.ok, true);

    const dup = await createFlatService(adminActor, repo, {
      flatNumber: "  a-101 ",
      monthlyAmount: "2000",
    });
    assert.equal(dup.ok, false);
    assert.match(dup.error, /already exists/i);
  });

  it("rejects editing a flat to another flat's number", async () => {
    const repo = createFakeRepo();
    const f1 = await createFlatService(adminActor, repo, {
      flatNumber: "A-101",
      monthlyAmount: "1500",
    });
    await createFlatService(adminActor, repo, {
      flatNumber: "A-102",
      monthlyAmount: "1800",
    });

    const editDup = await updateFlatService(adminActor, repo, {
      flatId: f1.flatId,
      flatNumber: "a-102",
      monthlyAmount: "1500",
    });
    assert.equal(editDup.ok, false);
    assert.match(editDup.error, /already exists/i);
  });
});

describe("two current residents in one flat", () => {
  it("blocks assigning a second current resident to an occupied flat", async () => {
    const repo = createFakeRepo();
    const flat = await createFlatService(adminActor, repo, {
      flatNumber: "B-201",
      monthlyAmount: "2200",
    });

    const first = await assignResidentService(adminActor, repo, {
      flatId: flat.flatId,
      fullName: "Resident One",
      mobile: "9999999991",
      email: "",
      relation: "owner",
      fromDate: "2026-01-01",
      temporaryPassword: "TempPassword1",
    });
    assert.equal(first.ok, true);

    const second = await assignResidentService(adminActor, repo, {
      flatId: flat.flatId,
      fullName: "Resident Two",
      mobile: "9999999992",
      email: "",
      relation: "tenant",
      fromDate: "2026-02-01",
      temporaryPassword: "TempPassword2",
    });
    assert.equal(second.ok, false);
    assert.match(second.error, /already has a current resident/i);
    assert.equal(repo.state.residencies.length, 1);
  });

  it("blocks admin linking themselves to an occupied flat", async () => {
    const repo = createFakeRepo();
    const flat = await createFlatService(adminActor, repo, {
      flatNumber: "B-202",
      monthlyAmount: "2200",
    });
    await assignResidentService(adminActor, repo, {
      flatId: flat.flatId,
      fullName: "Resident One",
      mobile: "9999999991",
      email: "",
      relation: "owner",
      fromDate: "2026-01-01",
      temporaryPassword: "TempPassword1",
    });

    const selfLink = await linkAdminSelfService(adminActor, repo, {
      flatId: flat.flatId,
      relation: "owner",
      fromDate: "2026-03-01",
    });
    assert.equal(selfLink.ok, false);
    assert.match(selfLink.error, /already has a current resident/i);
  });

  it("rolls back auth login if saving resident records fails", async () => {
    const repo = createFakeRepo();
    const flat = await createFlatService(adminActor, repo, {
      flatNumber: "C-301",
      monthlyAmount: "2500",
    });

    repo.state.assignError = {
      errorCode: "23505",
      errorMessage: "race condition occupied",
    };

    const result = await assignResidentService(adminActor, repo, {
      flatId: flat.flatId,
      fullName: "Resident Race",
      mobile: "9999999993",
      email: "",
      relation: "tenant",
      fromDate: "2026-02-01",
      temporaryPassword: "TempPassword3",
    });

    assert.equal(result.ok, false);
    assert.equal(repo.state.deletedAuthUsers.length, 1);
  });
});

describe("member calling admin actions", () => {
  it("blocks a member from calling every admin action", async () => {
    const repo = createFakeRepo();
    const calls = [
      createFlatService(memberActor, repo, { flatNumber: "X-1", monthlyAmount: "100" }),
      updateFlatService(memberActor, repo, { flatId: "flat-1", flatNumber: "X-1", monthlyAmount: "100" }),
      setFlatActiveService(memberActor, repo, { flatId: "flat-1", isActive: false }),
      assignResidentService(memberActor, repo, {
        flatId: "flat-1",
        fullName: "Test",
        mobile: "9999999999",
        email: "",
        relation: "owner",
        fromDate: "2026-01-01",
        temporaryPassword: "TempPassword1",
      }),
      linkAdminSelfService(memberActor, repo, {
        flatId: "flat-1",
        relation: "owner",
        fromDate: "2026-01-01",
      }),
      updateResidentService(memberActor, repo, {
        residencyId: "res-1",
        fullName: "Test",
        mobile: "9999999999",
        email: "",
        relation: "owner",
        fromDate: "2026-01-01",
      }),
      moveOutResidentService(memberActor, repo, {
        residencyId: "res-1",
        toDate: "2026-02-01",
      }),
      resetMemberPasswordService(memberActor, repo, {
        flatId: "flat-1",
        profileId: "user-1",
        temporaryPassword: "NewPassword1",
      }),
    ];

    const results = await Promise.all(calls);
    for (const result of results) {
      assert.equal(result.ok, false);
      assert.match(result.error, /only an active admin/i);
    }
  });
});

describe("password reset audit log & move out safety", () => {
  it("logs PASSWORD_RESET without storing the password", async () => {
    const repo = createFakeRepo();
    const flat = await createFlatService(adminActor, repo, {
      flatNumber: "D-401",
      monthlyAmount: "3000",
    });
    await assignResidentService(adminActor, repo, {
      flatId: flat.flatId,
      fullName: "Member One",
      mobile: "9888888888",
      email: "",
      relation: "owner",
      fromDate: "2026-01-01",
      temporaryPassword: "OldPassword1",
    });

    const memberProfileId = repo.state.profiles.find((p) => p.role === "member").id;
    const secretNewPassword = "VerySecretNewPassword99";

    const reset = await resetMemberPasswordService(adminActor, repo, {
      flatId: flat.flatId,
      profileId: memberProfileId,
      temporaryPassword: secretNewPassword,
    });
    assert.equal(reset.ok, true);
    assert.equal(repo.state.auditLogs.length, 1);
    assert.equal(repo.state.auditLogs[0].action, "PASSWORD_RESET");
    assert.equal(
      JSON.stringify(repo.state.auditLogs[0]).includes(secretNewPassword),
      false,
    );
  });

  it("keeps admin login active when moving admin out of their linked flat", async () => {
    const repo = createFakeRepo();
    const flat = await createFlatService(adminActor, repo, {
      flatNumber: "D-402",
      monthlyAmount: "3000",
    });
    await linkAdminSelfService(adminActor, repo, {
      flatId: flat.flatId,
      relation: "owner",
      fromDate: "2026-01-01",
    });

    const resId = repo.state.residencies[0].id;
    const moveOut = await moveOutResidentService(adminActor, repo, {
      residencyId: resId,
      toDate: "2026-06-30",
    });
    assert.equal(moveOut.ok, true);
    assert.equal(repo.state.profiles.find((p) => p.id === "admin-1").is_active, true);
  });
});
