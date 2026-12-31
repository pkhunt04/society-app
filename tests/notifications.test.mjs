import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";

const require = createRequire(import.meta.url);
const outDir = mkdtempSync(path.join(os.tmpdir(), "society-app-phase8-tests-"));

execFileSync(
  path.join(process.cwd(), "node_modules", ".bin", "tsc"),
  [
    "src/features/notifications/service.ts",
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

const {
  InMemoryNotificationDispatcher,
  getScheduledReminderTag,
  validateAnnouncementInput,
} = require(path.join(outDir, "service.js"));

after(() => {
  rmSync(outDir, { recursive: true, force: true });
});

const admin = {
  userId: "admin-1",
  role: "admin",
  isActive: true,
  mustChangePassword: false,
};

const member = {
  userId: "member-1",
  role: "member",
  isActive: true,
  mustChangePassword: false,
};

describe("notifications switch, recipients, and deduplication", () => {
  it("sends nothing when switch is off and never backfills skipped events when turned on", () => {
    const dispatcher = new InMemoryNotificationDispatcher();
    dispatcher.notificationsEnabled = false;

    assert.equal(
      dispatcher.dispatchFlatEvent("m1", true, "payment_recorded", "pay:1"),
      0,
    );
    assert.equal(
      dispatcher.dispatchBroadcastToActiveMembers(
        [{ id: "m1", role: "member", isActive: true }],
        "expense_added",
        "exp:1",
      ),
      0,
    );

    dispatcher.notificationsEnabled = true;
    assert.equal(dispatcher.records.length, 0);

    // New events after enabling DO send once
    assert.equal(
      dispatcher.dispatchFlatEvent("m1", true, "payment_recorded", "pay:2"),
      1,
    );
    // Duplicate event key is skipped
    assert.equal(
      dispatcher.dispatchFlatEvent("m1", true, "payment_recorded", "pay:2"),
      0,
    );
    assert.equal(dispatcher.records.length, 1);
  });

  it("broadcasts only to active members (excludes inactive and admins)", () => {
    const dispatcher = new InMemoryNotificationDispatcher();
    dispatcher.notificationsEnabled = true;

    const users = [
      { id: "admin-1", role: "admin", isActive: true },
      { id: "m-active-1", role: "member", isActive: true },
      { id: "m-active-2", role: "member", isActive: true },
      { id: "m-inactive", role: "member", isActive: false },
    ];

    const sent = dispatcher.dispatchBroadcastToActiveMembers(
      users,
      "announcement_published",
      "ann:1",
    );
    assert.equal(sent, 2);
    assert.deepEqual(
      dispatcher.records.map((r) => r.userId),
      ["m-active-1", "m-active-2"],
    );
  });

  it("reminds only flats that still owe money and prevents duplicate runs", () => {
    const dispatcher = new InMemoryNotificationDispatcher();
    dispatcher.notificationsEnabled = true;

    const flats = [
      { flatId: "f1", pendingPaise: BigInt(150000), residentUserId: "m1", residentActive: true },
      { flatId: "f2", pendingPaise: BigInt(0), residentUserId: "m2", residentActive: true },
      { flatId: "f3", pendingPaise: BigInt(50000), residentUserId: "m3", residentActive: false },
    ];

    assert.equal(dispatcher.dispatchPendingReminders(flats, "auto:2026-01:pre3"), 1);
    assert.equal(dispatcher.dispatchPendingReminders(flats, "auto:2026-01:pre3"), 0);
    assert.equal(dispatcher.records[0].userId, "m1");
  });
});

describe("reminder schedule & announcement role checks", () => {
  it("computes pre3 and post3 reminder dates accurately including month rollover", () => {
    // due_day = 5 -> pre3 is 2nd, post3 is 8th
    assert.equal(getScheduledReminderTag("2026-02-02", 5), "auto:2026-02:pre3");
    assert.equal(getScheduledReminderTag("2026-02-08", 5), "auto:2026-02:post3");
    assert.equal(getScheduledReminderTag("2026-02-05", 5), null);

    // due_day = 2 -> pre3 for Feb 2026 falls on 2026-01-30
    assert.equal(getScheduledReminderTag("2026-01-30", 2), "auto:2026-02:pre3");
    // due_day = 28 -> post3 for Feb 2026 falls on 2026-03-03? Check: Feb 28 + 3 = Mar 3
    assert.equal(getScheduledReminderTag("2026-02-25", 28), "auto:2026-02:pre3");
  });

  it("blocks members from creating announcements", () => {
    assert.equal(
      validateAnnouncementInput(member, {
        title: "Notice",
        body: "Hello",
        status: "published",
      }).ok,
      false,
    );
    assert.equal(
      validateAnnouncementInput(admin, {
        title: "AGM",
        body: "Sunday 10 AM",
        status: "published",
      }).ok,
      true,
    );
  });
});
