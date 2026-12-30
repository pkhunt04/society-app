import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";

const require = createRequire(import.meta.url);
const outDir = mkdtempSync(path.join(os.tmpdir(), "society-app-phase4-tests-"));

execFileSync(
  path.join(process.cwd(), "node_modules", ".bin", "tsc"),
  [
    "src/lib/money.ts",
    "src/features/billing/validation.ts",
    "src/features/billing/service.ts",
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

const { InMemoryBillingLedger } = require(
  path.join(outDir, "features/billing/service.js"),
);
const { validatePaymentInput } = require(
  path.join(outDir, "features/billing/validation.js"),
);

after(() => {
  rmSync(outDir, { recursive: true, force: true });
});

const admin = { role: "admin", isActive: true };
const member = { role: "member", isActive: true };

function setupLedger() {
  const ledger = new InMemoryBillingLedger();
  ledger.dueDay = 7;
  ledger.flats.set("f1", {
    id: "f1",
    flatNumber: "T-101",
    monthlyAmountPaise: BigInt(135000), // ₹1,350.00
    isActive: true,
  });
  ledger.flats.set("f2", {
    id: "f2",
    flatNumber: "T-102",
    monthlyAmountPaise: BigInt(247550), // ₹2,475.50
    isActive: true,
  });
  ledger.flats.set("f3", {
    id: "f3",
    flatNumber: "T-103",
    monthlyAmountPaise: BigInt(190000), // ₹1,900.00 (inactive)
    isActive: false,
  });
  return ledger;
}

describe("monthly charges & validation", () => {
  it("requires due_day and avoids duplicate charges when run twice", async () => {
    const ledger = setupLedger();
    ledger.dueDay = null;
    await assert.rejects(
      () => ledger.generateMonthlyCharges(admin, "2026-01-01"),
      /due day/i,
    );

    ledger.dueDay = 7;
    const first = await ledger.generateMonthlyCharges(admin, "2026-01-01");
    assert.equal(first.createdCount, 2); // skips inactive flat f3
    assert.equal(first.skippedCount, 0);

    const second = await ledger.generateMonthlyCharges(admin, "2026-01-01");
    assert.equal(second.createdCount, 0);
    assert.equal(second.skippedCount, 2);
  });

  it("blocks zero and negative payment amounts", () => {
    const zero = validatePaymentInput({
      flatId: "f1",
      amount: "0",
      paidOn: "2026-01-10",
      method: "cash",
      referenceNo: "",
      requestId: "req-zero",
    });
    assert.equal(zero.ok, false);

    const negative = validatePaymentInput({
      flatId: "f1",
      amount: "-100",
      paidOn: "2026-01-10",
      method: "upi",
      referenceNo: "",
      requestId: "req-neg",
    });
    assert.equal(negative.ok, false);
  });
});

describe("allocation rules", () => {
  it("handles full and partial payments accurately", async () => {
    const ledger = setupLedger();
    await ledger.generateMonthlyCharges(admin, "2026-01-01");

    // Full payment for f1 (₹1,350.00)
    await ledger.recordPayment(admin, {
      flatId: "f1",
      amount: "1350.00",
      paidOn: "2026-01-06",
      method: "upi",
      requestId: "req-full-1",
    });
    const s1 = ledger.getFlatSummary("f1");
    assert.equal(s1.charges[0].status, "paid");
    assert.equal(s1.charges[0].pending, "0.00");
    assert.equal(s1.advance, "0.00");

    // Partial payment for f2 (₹1,000.25 of ₹2,475.50)
    await ledger.recordPayment(admin, {
      flatId: "f2",
      amount: "1000.25",
      paidOn: "2026-01-08",
      method: "cash",
      requestId: "req-part-1",
    });
    const s2 = ledger.getFlatSummary("f2");
    assert.equal(s2.charges[0].status, "partially_paid");
    assert.equal(s2.charges[0].pending, "1475.25");
    assert.equal(s2.advance, "0.00");
  });

  it("carries advance automatically across several future months", async () => {
    const ledger = setupLedger();
    await ledger.generateMonthlyCharges(admin, "2026-01-01"); // ₹1,350.00

    // Pay ₹3,200.00 -> Jan paid (1350), advance 1850
    const pay = await ledger.recordPayment(admin, {
      flatId: "f1",
      amount: "3200.00",
      paidOn: "2026-01-05",
      method: "bank_transfer",
      requestId: "req-adv-1",
    });
    assert.equal(pay.allocatedAmount, "1350.00");
    assert.equal(pay.advanceRemaining, "1850.00");

    // Feb (1350) -> automatically paid in full, advance left 500
    await ledger.generateMonthlyCharges(admin, "2026-02-01");
    let summary = ledger.getFlatSummary("f1");
    assert.equal(summary.charges.find((c) => c.period === "2026-02-01").status, "paid");
    assert.equal(summary.advance, "500.00");

    // Mar (1350) -> automatically partially paid (500 paid, 850 pending), advance 0
    await ledger.generateMonthlyCharges(admin, "2026-03-01");
    summary = ledger.getFlatSummary("f1");
    const mar = summary.charges.find((c) => c.period === "2026-03-01");
    assert.equal(mar.status, "partially_paid");
    assert.equal(mar.paid, "500.00");
    assert.equal(mar.pending, "850.00");
    assert.equal(summary.advance, "0.00");
  });

  it("settles arrears before current month (oldest due first)", async () => {
    const ledger = setupLedger();
    await ledger.addArrears(admin, {
      flatId: "f1",
      amount: "920.00",
      asOfDate: "2025-12-15",
    });
    await ledger.generateMonthlyCharges(admin, "2026-01-01"); // ₹1,350.00

    // Pay ₹1,500.00 -> arrears ₹920 paid, Jan ₹580 paid / ₹770 pending
    await ledger.recordPayment(admin, {
      flatId: "f1",
      amount: "1500.00",
      paidOn: "2026-01-10",
      method: "cheque",
      requestId: "req-arr-1",
    });

    const summary = ledger.getFlatSummary("f1");
    const arrears = summary.charges.find((c) => c.type === "arrears");
    const jan = summary.charges.find((c) => c.type === "monthly");
    assert.equal(arrears.status, "paid");
    assert.equal(jan.status, "partially_paid");
    assert.equal(jan.paid, "580.00");
    assert.equal(jan.pending, "770.00");
  });

  it("voids payment with reason, preserves reversed rows, and replays remaining payments oldest-due-first", async () => {
    const ledger = setupLedger();
    await ledger.generateMonthlyCharges(admin, "2026-01-01"); // 1350
    await ledger.generateMonthlyCharges(admin, "2026-02-01"); // 1350
    await ledger.generateMonthlyCharges(admin, "2026-03-01"); // 1350

    const p1 = await ledger.recordPayment(admin, {
      flatId: "f1",
      amount: "1350.00",
      paidOn: "2026-01-05",
      method: "cash",
      requestId: "req-void-1",
    });
    await ledger.recordPayment(admin, {
      flatId: "f1",
      amount: "2000.00",
      paidOn: "2026-02-05",
      method: "upi",
      requestId: "req-void-2",
    });

    await assert.rejects(
      () => ledger.voidPayment(admin, { paymentId: p1.paymentId, reason: "   " }),
      /reason/i,
    );

    await ledger.voidPayment(admin, {
      paymentId: p1.paymentId,
      reason: "Entered against wrong flat",
    });

    // Replayed P2 (2000): Jan paid (1350), Feb partially paid (650 paid, 700 pending), Mar unpaid (1350)
    const summary = ledger.getFlatSummary("f1");
    assert.equal(summary.charges.find((c) => c.period === "2026-01-01").status, "paid");
    assert.equal(summary.charges.find((c) => c.period === "2026-02-01").paid, "650.00");
    assert.equal(summary.charges.find((c) => c.period === "2026-02-01").pending, "700.00");
    assert.equal(summary.charges.find((c) => c.period === "2026-03-01").status, "unpaid");
    assert.equal(summary.advance, "0.00");

    // Reversed allocation rows are preserved (never deleted)
    assert.equal(ledger.allocations.some((a) => a.isReversed), true);
  });

  it("handles double submit with same request_id and concurrent payments on same flat", async () => {
    const ledger = setupLedger();
    await ledger.generateMonthlyCharges(admin, "2026-01-01"); // 1350

    // Double submit
    const first = await ledger.recordPayment(admin, {
      flatId: "f1",
      amount: "1350.00",
      paidOn: "2026-01-06",
      method: "upi",
      requestId: "req-dup-1",
    });
    const dup = await ledger.recordPayment(admin, {
      flatId: "f1",
      amount: "1350.00",
      paidOn: "2026-01-06",
      method: "upi",
      requestId: "req-dup-1",
    });
    assert.equal(first.duplicate, false);
    assert.equal(dup.duplicate, true);
    assert.equal(dup.paymentId, first.paymentId);
    assert.equal(dup.receiptNo, first.receiptNo);
    assert.equal(ledger.payments.length, 1);

    // Two concurrent payments on f2 (₹2,475.50 due): ₹1,500 + ₹1,500 = ₹2,475.50 allocated + ₹524.50 advance
    await Promise.all([
      ledger.recordPayment(admin, {
        flatId: "f2",
        amount: "1500.00",
        paidOn: "2026-01-10",
        method: "upi",
        requestId: "req-conc-1",
      }),
      ledger.recordPayment(admin, {
        flatId: "f2",
        amount: "1500.00",
        paidOn: "2026-01-10",
        method: "cash",
        requestId: "req-conc-2",
      }),
    ]);
    const s2 = ledger.getFlatSummary("f2");
    assert.equal(s2.charges[0].status, "paid");
    assert.equal(s2.charges[0].paid, "2475.50");
    assert.equal(s2.advance, "524.50");
  });

  it("blocks a member from calling admin billing functions", async () => {
    const ledger = setupLedger();
    await assert.rejects(() => ledger.generateMonthlyCharges(member, "2026-01-01"));
    await assert.rejects(() =>
      ledger.addArrears(member, { flatId: "f1", amount: "100.00", asOfDate: "2025-12-01" }),
    );
    await assert.rejects(() =>
      ledger.recordPayment(member, {
        flatId: "f1",
        amount: "100.00",
        paidOn: "2026-01-05",
        method: "cash",
        requestId: "req-member",
      }),
    );
    await assert.rejects(() =>
      ledger.voidPayment(member, { paymentId: "pay-1", reason: "hack" }),
    );
  });
});
