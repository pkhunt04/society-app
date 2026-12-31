import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";

const require = createRequire(import.meta.url);
const outDir = mkdtempSync(path.join(os.tmpdir(), "society-app-phase6-tests-"));

execFileSync(
  path.join(process.cwd(), "node_modules", ".bin", "tsc"),
  [
    "src/lib/money.ts",
    "src/features/dashboard/service.ts",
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
  computeMonthTotals,
  validateTransferInput,
  validateVoidTransferInput,
} = require(path.join(outDir, "features/dashboard/service.js"));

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

const dataset = {
  openingDate: "2026-01-01",
  openingCash: "1000.00",
  openingBank: "5000.00",
  charges: [
    { id: "c-arr-a", flatId: "a", period: "2025-12-01", type: "arrears", amount: "800.00" },
    { id: "c-jan-a", flatId: "a", period: "2026-01-01", type: "monthly", amount: "1500.00" },
    { id: "c-jan-b", flatId: "b", period: "2026-01-01", type: "monthly", amount: "2000.00" },
    { id: "c-feb-a", flatId: "a", period: "2026-02-01", type: "monthly", amount: "1500.00" },
    { id: "c-feb-b", flatId: "b", period: "2026-02-01", type: "monthly", amount: "2000.00" },
  ],
  payments: [
    // Pre-opening-date payment (must be ignored)
    { id: "p-old", flatId: "a", paidOn: "2025-12-30", amount: "500.00", method: "cash", status: "active" },
    // Active payments
    { id: "p-1", flatId: "a", paidOn: "2026-01-05", amount: "2500.00", method: "cash", status: "active" },
    { id: "p-2", flatId: "b", paidOn: "2026-01-10", amount: "1200.00", method: "upi", status: "active" },
    // Voided payment (must be ignored)
    { id: "p-void", flatId: "b", paidOn: "2026-01-12", amount: "9999.00", method: "cash", status: "void" },
    // Feb payment (combines with P1's 200.00 advance)
    { id: "p-3", flatId: "a", paidOn: "2026-02-04", amount: "1300.00", method: "bank_transfer", status: "active" },
  ],
  allocations: [
    { paymentId: "p-1", chargeId: "c-arr-a", amount: "800.00", isReversed: false },
    { paymentId: "p-1", chargeId: "c-jan-a", amount: "1500.00", isReversed: false },
    { paymentId: "p-1", chargeId: "c-feb-a", amount: "200.00", isReversed: false },
    { paymentId: "p-2", chargeId: "c-jan-b", amount: "1200.00", isReversed: false },
    { paymentId: "p-3", chargeId: "c-feb-a", amount: "1300.00", isReversed: false },
    { paymentId: "p-void", chargeId: "c-jan-b", amount: "800.00", isReversed: true },
  ],
  otherIncome: [
    { receivedOn: "2026-01-15", amount: "700.00", method: "cheque", status: "active" },
    { receivedOn: "2026-01-16", amount: "400.00", method: "cash", status: "void" },
  ],
  expenses: [
    // Pre-opening-date expense (must be ignored)
    { expenseDate: "2025-12-28", amount: "200.00", method: "bank_transfer", status: "active" },
    { expenseDate: "2026-01-20", amount: "600.00", method: "cash", status: "active" },
    { expenseDate: "2026-01-22", amount: "1000.00", method: "upi", status: "active" },
    { expenseDate: "2026-01-25", amount: "5000.00", method: "cash", status: "void" },
  ],
  transfers: [
    { transferDate: "2026-01-28", amount: "1000.00", direction: "cash_to_bank", status: "active" },
    { transferDate: "2026-01-29", amount: "500.00", direction: "bank_to_cash", status: "void" },
  ],
};

describe("dashboard formulas", () => {
  it("matches every January 2026 figure including arrears, advance, voids, pre-opening cutoff, and transfer", () => {
    const jan = computeMonthTotals(dataset, "2026-01");

    assert.equal(jan.openingCash, "1000.00");
    assert.equal(jan.openingBank, "5000.00");
    assert.equal(jan.openingBalance, "6000.00");

    assert.equal(jan.expected, "3500.00"); // arrears 800 excluded
    assert.equal(jan.pendingForMonth, "800.00"); // 3500 - (1500 + 1200)
    assert.equal(jan.totalPending, "2800.00"); // Jan B (800) + Feb B (2000)

    assert.equal(jan.collectedCash, "2500.00");
    assert.equal(jan.collectedBank, "1200.00");
    assert.equal(jan.collected, "3700.00");

    assert.equal(jan.otherIncomeCash, "0.00");
    assert.equal(jan.otherIncomeBank, "700.00");
    assert.equal(jan.otherIncome, "700.00");

    assert.equal(jan.expensesCash, "600.00");
    assert.equal(jan.expensesBank, "1000.00");
    assert.equal(jan.expenses, "1600.00");

    // Transfer of 1000 cash -> bank changes split, NOT total balance
    assert.equal(jan.closingCash, "1900.00");
    assert.equal(jan.closingBank, "6900.00");
    assert.equal(jan.closingBalance, "8800.00");

    // Available balance includes Feb payment of 1300 to bank
    assert.equal(jan.availableCash, "1900.00");
    assert.equal(jan.availableBank, "8200.00");
    assert.equal(jan.availableBalance, "10100.00");
  });

  it("carries January closing directly into February opening", () => {
    const jan = computeMonthTotals(dataset, "2026-01");
    const feb = computeMonthTotals(dataset, "2026-02");

    assert.equal(feb.openingCash, jan.closingCash);
    assert.equal(feb.openingBank, jan.closingBank);
    assert.equal(feb.openingBalance, jan.closingBalance);

    assert.equal(feb.collectedCash, "0.00");
    assert.equal(feb.collectedBank, "1300.00");
    assert.equal(feb.closingCash, "1900.00");
    assert.equal(feb.closingBank, "8200.00");
    assert.equal(feb.closingBalance, "10100.00");
  });
});

describe("transfer authorization and validation", () => {
  it("blocks members and rejects invalid amounts or missing void reasons", () => {
    assert.equal(
      validateTransferInput(member, {
        transferDate: "2026-01-28",
        amount: "100",
        direction: "cash_to_bank",
        note: "",
      }).ok,
      false,
    );
    assert.equal(
      validateVoidTransferInput(member, {
        transferId: "t-1",
        reason: "mistake",
      }).ok,
      false,
    );
    assert.equal(
      validateTransferInput(admin, {
        transferDate: "2026-01-28",
        amount: "0",
        direction: "cash_to_bank",
        note: "",
      }).ok,
      false,
    );
    assert.equal(
      validateVoidTransferInput(admin, {
        transferId: "t-1",
        reason: "   ",
      }).ok,
      false,
    );

    const valid = validateTransferInput(admin, {
      transferDate: "2026-01-28",
      amount: "1000.5",
      direction: "cash_to_bank",
      note: "Deposit",
    });
    assert.equal(valid.ok, true);
    assert.equal(valid.data.amount, "1000.50");
  });
});
