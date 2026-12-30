import { parseNonNegativeMoney, parsePositiveMoney } from "../../lib/money";

export type PaymentMethod = "cash" | "upi" | "bank_transfer" | "cheque";

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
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

export function normalizeMonthInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}$/.test(trimmed)) {
    const candidate = `${trimmed}-01`;
    return isValidIsoDate(candidate) ? candidate : null;
  }
  if (isValidIsoDate(trimmed)) {
    return `${trimmed.slice(0, 7)}-01`;
  }
  return null;
}

export function validateSettingsInput(input: {
  name: string;
  dueDay: string;
  openingCash: string;
  openingBank: string;
  openingDate: string;
}):
  | {
      ok: true;
      data: {
        name: string;
        dueDay: number;
        openingCash: string;
        openingBank: string;
        openingDate: string;
      };
    }
  | { ok: false; error: string } {
  const name = input.name.trim();
  if (!name) return { ok: false, error: "Society name is required." };

  const dueDayRaw = input.dueDay.trim();
  if (!/^\d+$/.test(dueDayRaw)) {
    return { ok: false, error: "Due day must be a whole number from 1 to 28." };
  }
  const dueDay = Number(dueDayRaw);
  if (dueDay < 1 || dueDay > 28) {
    return { ok: false, error: "Due day must be between 1 and 28." };
  }

  const openingCash = parseNonNegativeMoney(input.openingCash);
  if (!openingCash) {
    return { ok: false, error: "Opening cash must be 0 or greater." };
  }

  const openingBank = parseNonNegativeMoney(input.openingBank);
  if (!openingBank) {
    return { ok: false, error: "Opening bank balance must be 0 or greater." };
  }

  const openingDate = input.openingDate.trim();
  if (!isValidIsoDate(openingDate)) {
    return { ok: false, error: "Enter a valid opening date." };
  }

  return {
    ok: true,
    data: { name, dueDay, openingCash, openingBank, openingDate },
  };
}

export function validateArrearsInput(input: {
  flatId: string;
  amount: string;
  asOfDate: string;
}):
  | { ok: true; data: { flatId: string; amount: string; asOfDate: string } }
  | { ok: false; error: string } {
  const flatId = input.flatId.trim();
  if (!flatId) return { ok: false, error: "Select a flat." };

  const amount = parsePositiveMoney(input.amount);
  if (!amount) {
    return { ok: false, error: "Arrears amount must be greater than 0." };
  }

  const asOfDate = input.asOfDate.trim();
  if (!isValidIsoDate(asOfDate)) {
    return { ok: false, error: "Enter a valid as-of date." };
  }

  return { ok: true, data: { flatId, amount, asOfDate } };
}

export function validatePaymentInput(input: {
  flatId: string;
  amount: string;
  paidOn: string;
  method: string;
  referenceNo: string;
  requestId: string;
}):
  | {
      ok: true;
      data: {
        flatId: string;
        amount: string;
        paidOn: string;
        method: PaymentMethod;
        referenceNo: string | null;
        requestId: string;
      };
    }
  | { ok: false; error: string } {
  const flatId = input.flatId.trim();
  if (!flatId) return { ok: false, error: "Select a flat." };

  const amount = parsePositiveMoney(input.amount);
  if (!amount) {
    return { ok: false, error: "Payment amount must be greater than 0." };
  }

  const paidOn = input.paidOn.trim();
  if (!isValidIsoDate(paidOn)) {
    return { ok: false, error: "Enter a valid payment date." };
  }

  if (
    input.method !== "cash" &&
    input.method !== "upi" &&
    input.method !== "bank_transfer" &&
    input.method !== "cheque"
  ) {
    return { ok: false, error: "Select a valid payment method." };
  }

  const requestId = input.requestId.trim();
  if (!requestId) {
    return { ok: false, error: "Missing request ID. Refresh and try again." };
  }

  const referenceNo = input.referenceNo.trim() || null;

  return {
    ok: true,
    data: {
      flatId,
      amount,
      paidOn,
      method: input.method,
      referenceNo,
      requestId,
    },
  };
}

export function validateVoidInput(input: {
  paymentId: string;
  reason: string;
}):
  | { ok: true; data: { paymentId: string; reason: string } }
  | { ok: false; error: string } {
  const paymentId = input.paymentId.trim();
  if (!paymentId) return { ok: false, error: "Payment not found." };

  const reason = input.reason.trim();
  if (!reason) {
    return { ok: false, error: "A reason is required to void a payment." };
  }

  return { ok: true, data: { paymentId, reason } };
}
