import { parsePositiveMoney } from "../../lib/money";

export type ResidentRelation = "owner" | "tenant";

export function normalizeFlatNumber(raw: string): string {
  return raw.trim();
}

export function flatNumberComparisonKey(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidIsoDate(raw: string): boolean {
  const trimmed = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return false;
  }

  const [yearStr, monthStr, dayStr] = trimmed.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }

  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

export function validateFlatInput(input: {
  flatNumber: string;
  monthlyAmount: string;
}):
  | { ok: true; data: { flatNumber: string; monthlyAmount: string } }
  | { ok: false; error: string } {
  const flatNumber = normalizeFlatNumber(input.flatNumber);
  if (!flatNumber) {
    return { ok: false, error: "Flat number is required." };
  }

  const monthlyAmount = parsePositiveMoney(input.monthlyAmount);
  if (!monthlyAmount) {
    return {
      ok: false,
      error: "Monthly amount must be greater than 0 with up to 2 decimal places.",
    };
  }

  return { ok: true, data: { flatNumber, monthlyAmount } };
}

export function validateEmailOptional(raw: string): {
  ok: true;
  email: string | null;
} | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, email: null };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return { ok: false, error: "Enter a valid email address or leave it blank." };
  }
  return { ok: true, email: trimmed.toLowerCase() };
}

export function validateRelation(raw: string): ResidentRelation | null {
  if (raw === "owner" || raw === "tenant") {
    return raw;
  }
  return null;
}

export function validatePassword(raw: string): string | null {
  if (raw.length < 8) {
    return "Password must be at least 8 characters long.";
  }
  return null;
}

export function validateResidentBaseInput(input: {
  fullName: string;
  mobile: string;
  email: string;
  relation: string;
  fromDate: string;
}):
  | {
      ok: true;
      data: {
        fullName: string;
        mobile: string;
        email: string | null;
        relation: ResidentRelation;
        fromDate: string;
      };
    }
  | { ok: false; error: string } {
  const fullName = input.fullName.trim();
  if (!fullName) {
    return { ok: false, error: "Resident name is required." };
  }

  const mobile = input.mobile.trim();
  if (!mobile) {
    return { ok: false, error: "Mobile number is required." };
  }

  const emailResult = validateEmailOptional(input.email);
  if (!emailResult.ok) {
    return emailResult;
  }

  const relation = validateRelation(input.relation);
  if (!relation) {
    return { ok: false, error: "Select owner or tenant." };
  }

  const fromDate = input.fromDate.trim();
  if (!isValidIsoDate(fromDate)) {
    return { ok: false, error: "Enter a valid move-in date." };
  }

  return {
    ok: true,
    data: {
      fullName,
      mobile,
      email: emailResult.email,
      relation,
      fromDate,
    },
  };
}

export function validateMoveOutDate(
  fromDate: string,
  toDate: string,
): { ok: true; toDate: string } | { ok: false; error: string } {
  const trimmed = toDate.trim();
  if (!isValidIsoDate(trimmed)) {
    return { ok: false, error: "Enter a valid move-out date." };
  }
  if (trimmed < fromDate) {
    return {
      ok: false,
      error: "Move-out date cannot be before the move-in date.",
    };
  }
  return { ok: true, toDate: trimmed };
}
