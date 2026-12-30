import { parsePositiveMoney } from "../../lib/money";

export type MoneyMethod = "cash" | "upi" | "bank_transfer" | "cheque";

export const MAX_BILL_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export const MONEY_METHOD_LABELS: Record<MoneyMethod, string> = {
  cash: "Cash",
  upi: "UPI",
  bank_transfer: "Bank transfer",
  cheque: "Cheque",
};

export function isValidIsoDate(raw: string): boolean {
  const trimmed = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return false;

  const [y, m, d] = trimmed.split("-").map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function normalizeMonthParam(raw: string): string | null {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}$/.test(trimmed)) {
    return isValidIsoDate(`${trimmed}-01`) ? trimmed : null;
  }
  return null;
}

export function getMonthDateRange(month: string): {
  startDate: string;
  endDate: string;
} {
  const [y, m] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    startDate: `${month}-01`,
    endDate: `${month}-${String(lastDay).padStart(2, "0")}`,
  };
}

export function isValidMethod(raw: string): raw is MoneyMethod {
  return (
    raw === "cash" ||
    raw === "upi" ||
    raw === "bank_transfer" ||
    raw === "cheque"
  );
}

export function validateCategoryName(
  raw: string,
): { ok: true; name: string } | { ok: false; error: string } {
  const name = raw.trim();
  if (!name) return { ok: false, error: "Category name is required." };
  return { ok: true, name };
}

export function validateExpenseInput(
  input: {
    title: string;
    categoryId: string;
    amount: string;
    expenseDate: string;
    method: string;
    description: string;
    editReason?: string;
  },
  requireEditReason: boolean,
):
  | {
      ok: true;
      data: {
        title: string;
        categoryId: string;
        amount: string;
        expenseDate: string;
        method: MoneyMethod;
        description: string | null;
        editReason: string | null;
      };
    }
  | { ok: false; error: string } {
  const title = input.title.trim();
  if (!title) return { ok: false, error: "Title is required." };

  const categoryId = input.categoryId.trim();
  if (!categoryId) return { ok: false, error: "Select a category." };

  const amount = parsePositiveMoney(input.amount);
  if (!amount) {
    return { ok: false, error: "Amount must be greater than 0." };
  }

  const expenseDate = input.expenseDate.trim();
  if (!isValidIsoDate(expenseDate)) {
    return { ok: false, error: "Enter a valid expense date." };
  }

  if (!isValidMethod(input.method)) {
    return { ok: false, error: "Select a valid payment method." };
  }

  const editReason = (input.editReason ?? "").trim();
  if (requireEditReason && !editReason) {
    return { ok: false, error: "A reason is required to edit an expense." };
  }

  return {
    ok: true,
    data: {
      title,
      categoryId,
      amount,
      expenseDate,
      method: input.method,
      description: input.description.trim() || null,
      editReason: editReason || null,
    },
  };
}

export function validateOtherIncomeInput(
  input: {
    title: string;
    amount: string;
    receivedOn: string;
    method: string;
    referenceNo: string;
    editReason?: string;
  },
  requireEditReason: boolean,
):
  | {
      ok: true;
      data: {
        title: string;
        amount: string;
        receivedOn: string;
        method: MoneyMethod;
        referenceNo: string | null;
        editReason: string | null;
      };
    }
  | { ok: false; error: string } {
  const title = input.title.trim();
  if (!title) return { ok: false, error: "Title is required." };

  const amount = parsePositiveMoney(input.amount);
  if (!amount) {
    return { ok: false, error: "Amount must be greater than 0." };
  }

  const receivedOn = input.receivedOn.trim();
  if (!isValidIsoDate(receivedOn)) {
    return { ok: false, error: "Enter a valid received date." };
  }

  if (!isValidMethod(input.method)) {
    return { ok: false, error: "Select a valid payment method." };
  }

  const editReason = (input.editReason ?? "").trim();
  if (requireEditReason && !editReason) {
    return { ok: false, error: "A reason is required to edit income." };
  }

  return {
    ok: true,
    data: {
      title,
      amount,
      receivedOn,
      method: input.method,
      referenceNo: input.referenceNo.trim() || null,
      editReason: editReason || null,
    },
  };
}

export function validateVoidReason(
  raw: string,
): { ok: true; reason: string } | { ok: false; error: string } {
  const reason = raw.trim();
  if (!reason) {
    return { ok: false, error: "A reason is required to void this record." };
  }
  return { ok: true, reason };
}

function getFileExtension(filename: string): string {
  const dot = filename.lastIndexOf(".");
  if (dot < 0) return "";
  return filename.slice(dot + 1).toLowerCase();
}

function isJpeg(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  );
}

function isPng(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  );
}

function isPdf(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 5 &&
    bytes[0] === 0x25 && // %
    bytes[1] === 0x50 && // P
    bytes[2] === 0x44 && // D
    bytes[3] === 0x46 && // F
    bytes[4] === 0x2d // -
  );
}

/**
 * Server-side bill validation: enforces size <= 5 MB, matching file extension,
 * and actual magic-byte header verification (JPG, PNG, or PDF only).
 */
export function validateBillFile(input: {
  name: string;
  size: number;
  bytes: Uint8Array;
}):
  | { ok: true; ext: "jpg" | "png" | "pdf"; contentType: string }
  | { ok: false; error: string } {
  if (input.size <= 0 || input.bytes.length === 0) {
    return { ok: false, error: "Bill file is empty." };
  }

  if (input.size > MAX_BILL_SIZE_BYTES || input.bytes.length > MAX_BILL_SIZE_BYTES) {
    return { ok: false, error: "Bill file must be 5 MB or smaller." };
  }

  const ext = getFileExtension(input.name);

  if ((ext === "jpg" || ext === "jpeg") && isJpeg(input.bytes)) {
    return { ok: true, ext: "jpg", contentType: "image/jpeg" };
  }

  if (ext === "png" && isPng(input.bytes)) {
    return { ok: true, ext: "png", contentType: "image/png" };
  }

  if (ext === "pdf" && isPdf(input.bytes)) {
    return { ok: true, ext: "pdf", contentType: "application/pdf" };
  }

  return {
    ok: false,
    error: "Only valid JPG, PNG, or PDF files (up to 5 MB) are allowed.",
  };
}
