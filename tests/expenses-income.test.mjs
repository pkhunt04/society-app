import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";

const require = createRequire(import.meta.url);
const outDir = mkdtempSync(path.join(os.tmpdir(), "society-app-phase5-tests-"));

execFileSync(
  path.join(process.cwd(), "node_modules", ".bin", "tsc"),
  [
    "src/lib/money.ts",
    "src/features/expenses/validation.ts",
    "src/features/expenses/service.ts",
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

const { MAX_BILL_SIZE_BYTES, validateBillFile } = require(
  path.join(outDir, "features/expenses/validation.js"),
);
const {
  calculateActiveTotal,
  checkBillAccess,
  filterExpensesForMember,
  guardCategoryAction,
  guardCreateExpenseAction,
  guardCreateOtherIncomeAction,
  guardUpdateExpenseAction,
  guardUpdateOtherIncomeAction,
  guardVoidAction,
} = require(path.join(outDir, "features/expenses/service.js"));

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

const validJpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const validPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const validPdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
const fakeText = new Uint8Array([0x48, 0x65, 0x6c, 0x6c, 0x6f, 0x20, 0x77, 0x6f, 0x72, 0x6c, 0x64]);

describe("member cannot add, edit, or void", () => {
  it("blocks member from category, expense, and other income mutations", () => {
    assert.equal(guardCategoryAction(member, "Repairs").ok, false);
    assert.equal(
      guardCreateExpenseAction(member, {
        title: "Pump",
        categoryId: "cat-1",
        amount: "500",
        expenseDate: "2026-01-10",
        method: "cash",
        description: "",
      }).ok,
      false,
    );
    assert.equal(
      guardUpdateExpenseAction(member, {
        title: "Pump",
        categoryId: "cat-1",
        amount: "500",
        expenseDate: "2026-01-10",
        method: "cash",
        description: "",
        editReason: "Typo",
      }).ok,
      false,
    );
    assert.equal(guardVoidAction(member, "Duplicate").ok, false);
    assert.equal(
      guardCreateOtherIncomeAction(member, {
        title: "Hall booking",
        amount: "1000",
        receivedOn: "2026-01-12",
        method: "upi",
        referenceNo: "",
      }).ok,
      false,
    );
    assert.equal(
      guardUpdateOtherIncomeAction(member, {
        title: "Hall booking",
        amount: "1000",
        receivedOn: "2026-01-12",
        method: "upi",
        referenceNo: "",
        editReason: "Fix",
      }).ok,
      false,
    );
  });

  it("requires an edit reason for admin edits", () => {
    const expEdit = guardUpdateExpenseAction(admin, {
      title: "Water",
      categoryId: "cat-1",
      amount: "500",
      expenseDate: "2026-01-10",
      method: "cash",
      description: "",
      editReason: "   ",
    });
    assert.equal(expEdit.ok, false);
    assert.match(expEdit.error, /reason/i);

    const incEdit = guardUpdateOtherIncomeAction(admin, {
      title: "Hall",
      amount: "1000",
      receivedOn: "2026-01-12",
      method: "upi",
      referenceNo: "",
      editReason: "",
    });
    assert.equal(incEdit.ok, false);
    assert.match(incEdit.error, /reason/i);
  });
});

describe("bill file validation", () => {
  it("accepts valid JPG, PNG, and PDF under 5 MB", () => {
    const jpg = validateBillFile({ name: "bill.JPG", size: validJpg.length, bytes: validJpg });
    assert.equal(jpg.ok, true);
    assert.equal(jpg.contentType, "image/jpeg");

    const png = validateBillFile({ name: "bill.png", size: validPng.length, bytes: validPng });
    assert.equal(png.ok, true);
    assert.equal(png.contentType, "image/png");

    const pdf = validateBillFile({ name: "bill.pdf", size: validPdf.length, bytes: validPdf });
    assert.equal(pdf.ok, true);
    assert.equal(pdf.contentType, "application/pdf");
  });

  it("refuses empty, oversized, wrong-extension, and spoofed files", () => {
    assert.equal(
      validateBillFile({ name: "bill.jpg", size: 0, bytes: new Uint8Array() }).ok,
      false,
    );
    assert.equal(
      validateBillFile({
        name: "bill.jpg",
        size: MAX_BILL_SIZE_BYTES + 1,
        bytes: validJpg,
      }).ok,
      false,
    );
    assert.equal(
      validateBillFile({ name: "bill.svg", size: fakeText.length, bytes: fakeText }).ok,
      false,
    );
    assert.equal(
      validateBillFile({ name: "fake.jpg", size: fakeText.length, bytes: fakeText }).ok,
      false,
    );
    assert.equal(
      validateBillFile({ name: "fake.pdf", size: validPng.length, bytes: validPng }).ok,
      false,
    );
  });
});

describe("bill access control", () => {
  it("blocks logged-out users from opening a bill", () => {
    const decision = checkBillAccess({
      actor: null,
      expenseStatus: "active",
      currentReceiptPath: "expenses/e1/bill.jpg",
      requestedPath: "expenses/e1/bill.jpg",
      historicalPaths: [],
    });
    assert.equal(decision.allowed, false);
    assert.equal(decision.status, 401);
  });

  it("blocks members from voided or replaced historical bills, allows active current bill", () => {
    const activeCurrent = checkBillAccess({
      actor: member,
      expenseStatus: "active",
      currentReceiptPath: "expenses/e1/new.jpg",
      requestedPath: "expenses/e1/new.jpg",
      historicalPaths: ["expenses/e1/old.jpg"],
    });
    assert.equal(activeCurrent.allowed, true);

    const oldBillForMember = checkBillAccess({
      actor: member,
      expenseStatus: "active",
      currentReceiptPath: "expenses/e1/new.jpg",
      requestedPath: "expenses/e1/old.jpg",
      historicalPaths: ["expenses/e1/old.jpg"],
    });
    assert.equal(oldBillForMember.allowed, false);

    const voidedBillForMember = checkBillAccess({
      actor: member,
      expenseStatus: "void",
      currentReceiptPath: "expenses/e1/new.jpg",
      requestedPath: "expenses/e1/new.jpg",
      historicalPaths: [],
    });
    assert.equal(voidedBillForMember.allowed, false);

    const oldBillForAdmin = checkBillAccess({
      actor: admin,
      expenseStatus: "active",
      currentReceiptPath: "expenses/e1/new.jpg",
      requestedPath: "expenses/e1/old.jpg",
      historicalPaths: ["expenses/e1/old.jpg"],
    });
    assert.equal(oldBillForAdmin.allowed, true);
  });
});

describe("voided entries excluded from totals and member view", () => {
  it("excludes voided entries using exact BigInt paise math", () => {
    const entries = [
      { id: "1", amount: "1250.50", status: "active" },
      { id: "2", amount: "9999.99", status: "void" },
      { id: "3", amount: "349.75", status: "active" },
    ];

    assert.equal(calculateActiveTotal(entries), "1600.25");
    assert.deepEqual(
      filterExpensesForMember(entries).map((e) => e.id),
      ["1", "3"],
    );
  });
});
