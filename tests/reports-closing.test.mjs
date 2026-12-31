import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";

const require = createRequire(import.meta.url);
const outDir = mkdtempSync(path.join(os.tmpdir(), "society-app-phase7-tests-"));

execFileSync(
  path.join(process.cwd(), "node_modules", ".bin", "tsc"),
  [
    "src/lib/money.ts",
    "src/features/reports/csv.ts",
    "src/features/reports/service.ts",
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

const { buildCsv, escapeCsvCell } = require(
  path.join(outDir, "features/reports/csv.js"),
);
const {
  canCloseMonth,
  getFinancialYearRange,
  nextMonthString,
  normalizeReportPeriod,
} = require(path.join(outDir, "features/reports/service.js"));
const { computeMonthTotals } = require(
  path.join(outDir, "features/dashboard/service.js"),
);

after(() => {
  rmSync(outDir, { recursive: true, force: true });
});

describe("CSV export & formula injection protection", () => {
  it("guards formula starters while keeping Excel UTF-8 BOM and valid negative numbers", () => {
    assert.equal(escapeCsvCell("=SUM(A1:A2)"), "'=SUM(A1:A2)");
    assert.equal(escapeCsvCell("+cmd|' /C calc'!A0"), "'+cmd|' /C calc'!A0");
    assert.equal(escapeCsvCell("-2+3"), "'-2+3");
    assert.equal(escapeCsvCell("@HYPERLINK"), "'@HYPERLINK");
    assert.equal(escapeCsvCell("-150.00"), "-150.00");
    assert.equal(escapeCsvCell('Lift, "Main"'), '"Lift, ""Main"""');

    const csv = buildCsv(["Title", "Amount"], [["=1+1", "500.00"]]);
    assert.equal(csv.startsWith("\uFEFF"), true);
    assert.match(csv, /'=1\+1,500\.00/);
  });
});

describe("financial year and sequential month closing rules", () => {
  it("builds April–March financial year ranges accurately", () => {
    assert.deepEqual(getFinancialYearRange("2025"), {
      startMonth: "2025-04",
      endMonth: "2026-03",
      label: "FY 2025-26",
    });
    assert.equal(nextMonthString("2025-12"), "2026-01");
    assert.deepEqual(normalizeReportPeriod("fy", "2025", "2026-01"), {
      mode: "fy",
      value: "2025",
    });
  });

  it("enforces sequential closing and ended months only", () => {
    // Current month cannot be closed
    assert.equal(
      canCloseMonth({
        targetMonth: "2026-03",
        currentMonthIst: "2026-03",
        openingMonth: "2026-01",
        lastClosedMonth: "2026-02",
      }).ok,
      false,
    );

    // Out-of-order closing rejected
    assert.equal(
      canCloseMonth({
        targetMonth: "2026-02",
        currentMonthIst: "2026-03",
        openingMonth: "2026-01",
        lastClosedMonth: null,
      }).ok,
      false,
    );

    // Valid sequential close allowed
    assert.equal(
      canCloseMonth({
        targetMonth: "2026-01",
        currentMonthIst: "2026-03",
        openingMonth: "2026-01",
        lastClosedMonth: null,
      }).ok,
      true,
    );
    assert.equal(
      canCloseMonth({
        targetMonth: "2026-02",
        currentMonthIst: "2026-03",
        openingMonth: "2026-01",
        lastClosedMonth: "2026-01",
      }).ok,
      true,
    );
  });
});

describe("report totals match dashboard totals", () => {
  it("reconciles opening + collected + other income - expenses = closing", () => {
    const totals = computeMonthTotals(
      {
        openingDate: "2026-01-01",
        openingCash: "1000.00",
        openingBank: "4000.00",
        charges: [{ id: "c1", flatId: "a", period: "2026-01-01", type: "monthly", amount: "2000.00" }],
        payments: [{ id: "p1", flatId: "a", paidOn: "2026-01-05", amount: "2000.00", method: "upi", status: "active" }],
        allocations: [{ paymentId: "p1", chargeId: "c1", amount: "2000.00", isReversed: false }],
        otherIncome: [{ receivedOn: "2026-01-10", amount: "500.00", method: "cash", status: "active" }],
        expenses: [{ expenseDate: "2026-01-15", amount: "750.00", method: "cash", status: "active" }],
        transfers: [],
      },
      "2026-01",
    );

    assert.equal(totals.openingBalance, "5000.00");
    assert.equal(totals.closingCash, "750.00");
    assert.equal(totals.closingBank, "6000.00");
    assert.equal(totals.closingBalance, "6750.00");
  });
});
