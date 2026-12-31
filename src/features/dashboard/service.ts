import { moneyToPaise, paiseToMoneyString } from "../../lib/money";

export type TransferDirection = "cash_to_bank" | "bank_to_cash";

export type Actor = {
  userId: string;
  role: "admin" | "member";
  isActive: boolean;
  mustChangePassword: boolean;
};

export function assertActiveAdmin(actor: Actor | null): string | null {
  if (
    !actor ||
    actor.role !== "admin" ||
    !actor.isActive ||
    actor.mustChangePassword
  ) {
    return "Only an active admin can perform this action.";
  }
  return null;
}

function isValidIsoDate(raw: string): boolean {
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

export function validateTransferInput(
  actor: Actor | null,
  input: {
    transferDate: string;
    amount: string;
    direction: string;
    note: string;
  },
):
  | {
      ok: true;
      data: {
        transferDate: string;
        amount: string;
        direction: TransferDirection;
        note: string | null;
      };
    }
  | { ok: false; error: string } {
  const authError = assertActiveAdmin(actor);
  if (authError) return { ok: false, error: authError };

  const transferDate = input.transferDate.trim();
  if (!isValidIsoDate(transferDate)) {
    return { ok: false, error: "Enter a valid transfer date." };
  }

  let amountPaise: bigint;
  try {
    amountPaise = moneyToPaise(input.amount);
  } catch {
    return { ok: false, error: "Amount must be greater than 0." };
  }
  if (amountPaise <= BigInt(0)) {
    return { ok: false, error: "Amount must be greater than 0." };
  }

  if (input.direction !== "cash_to_bank" && input.direction !== "bank_to_cash") {
    return { ok: false, error: "Select a valid transfer direction." };
  }

  return {
    ok: true,
    data: {
      transferDate,
      amount: paiseToMoneyString(amountPaise),
      direction: input.direction,
      note: input.note.trim() || null,
    },
  };
}

export function validateVoidTransferInput(
  actor: Actor | null,
  input: { transferId: string; reason: string },
):
  | { ok: true; data: { transferId: string; reason: string } }
  | { ok: false; error: string } {
  const authError = assertActiveAdmin(actor);
  if (authError) return { ok: false, error: authError };

  const transferId = input.transferId.trim();
  if (!transferId) return { ok: false, error: "Transfer not found." };

  const reason = input.reason.trim();
  if (!reason) {
    return { ok: false, error: "A reason is required to void a transfer." };
  }

  return { ok: true, data: { transferId, reason } };
}

export type SocietyDataset = {
  openingDate: string;
  openingCash: string;
  openingBank: string;
  charges: Array<{
    id: string;
    flatId: string;
    period: string; // YYYY-MM-01
    type: "monthly" | "arrears";
    amount: string;
  }>;
  payments: Array<{
    id: string;
    flatId: string;
    paidOn: string;
    amount: string;
    method: "cash" | "upi" | "bank_transfer" | "cheque";
    status: "active" | "void";
  }>;
  allocations: Array<{
    paymentId: string;
    chargeId: string;
    amount: string;
    isReversed: boolean;
  }>;
  otherIncome: Array<{
    receivedOn: string;
    amount: string;
    method: "cash" | "upi" | "bank_transfer" | "cheque";
    status: "active" | "void";
  }>;
  expenses: Array<{
    expenseDate: string;
    amount: string;
    method: "cash" | "upi" | "bank_transfer" | "cheque";
    status: "active" | "void";
  }>;
  transfers: Array<{
    transferDate: string;
    amount: string;
    direction: TransferDirection;
    status: "active" | "void";
  }>;
};

function getMonthBounds(month: string) {
  const [y, m] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    start: `${month}-01`,
    end: `${month}-${String(lastDay).padStart(2, "0")}`,
  };
}

function computeCashBankPaise(
  data: SocietyDataset,
  cutoffDate: string | null,
  inclusive: boolean,
): { cash: bigint; bank: bigint } {
  let cash = moneyToPaise(data.openingCash);
  let bank = moneyToPaise(data.openingBank);

  const inRange = (date: string) => {
    if (date < data.openingDate) return false;
    if (cutoffDate === null) return true;
    return inclusive ? date <= cutoffDate : date < cutoffDate;
  };

  for (const p of data.payments) {
    if (p.status !== "active" || !inRange(p.paidOn)) continue;
    const amt = moneyToPaise(p.amount);
    if (p.method === "cash") cash += amt;
    else bank += amt;
  }

  for (const oi of data.otherIncome) {
    if (oi.status !== "active" || !inRange(oi.receivedOn)) continue;
    const amt = moneyToPaise(oi.amount);
    if (oi.method === "cash") cash += amt;
    else bank += amt;
  }

  for (const e of data.expenses) {
    if (e.status !== "active" || !inRange(e.expenseDate)) continue;
    const amt = moneyToPaise(e.amount);
    if (e.method === "cash") cash -= amt;
    else bank -= amt;
  }

  for (const t of data.transfers) {
    if (t.status !== "active" || !inRange(t.transferDate)) continue;
    const amt = moneyToPaise(t.amount);
    if (t.direction === "cash_to_bank") {
      cash -= amt;
      bank += amt;
    } else {
      bank -= amt;
      cash += amt;
    }
  }

  return { cash, bank };
}

/**
 * Pure BigInt paise reference implementation matching get_society_month_totals().
 */
export function computeMonthTotals(data: SocietyDataset, month: string) {
  const { start, end } = getMonthBounds(month);
  const effectiveStart = start > data.openingDate ? start : data.openingDate;
  const inMonth = (d: string) => d >= effectiveStart && d <= end;

  const opening = computeCashBankPaise(data, start, false);
  const closing = computeCashBankPaise(data, end, true);
  const available = computeCashBankPaise(data, null, true);

  let expected = BigInt(0);
  let settledForMonth = BigInt(0);
  let totalPending = BigInt(0);

  for (const c of data.charges) {
    const cAmt = moneyToPaise(c.amount);
    const paid = data.allocations
      .filter((a) => a.chargeId === c.id && !a.isReversed)
      .reduce((acc, a) => acc + moneyToPaise(a.amount), BigInt(0));
    const pending = cAmt > paid ? cAmt - paid : BigInt(0);
    totalPending += pending;

    if (c.period === start && c.type === "monthly") {
      expected += cAmt;
      settledForMonth += paid;
    }
  }

  const pendingForMonth = expected > settledForMonth ? expected - settledForMonth : BigInt(0);

  let collectedCash = BigInt(0);
  let collectedBank = BigInt(0);
  for (const p of data.payments) {
    if (p.status !== "active" || !inMonth(p.paidOn)) continue;
    const amt = moneyToPaise(p.amount);
    if (p.method === "cash") collectedCash += amt;
    else collectedBank += amt;
  }

  let otherIncomeCash = BigInt(0);
  let otherIncomeBank = BigInt(0);
  for (const oi of data.otherIncome) {
    if (oi.status !== "active" || !inMonth(oi.receivedOn)) continue;
    const amt = moneyToPaise(oi.amount);
    if (oi.method === "cash") otherIncomeCash += amt;
    else otherIncomeBank += amt;
  }

  let expensesCash = BigInt(0);
  let expensesBank = BigInt(0);
  for (const e of data.expenses) {
    if (e.status !== "active" || !inMonth(e.expenseDate)) continue;
    const amt = moneyToPaise(e.amount);
    if (e.method === "cash") expensesCash += amt;
    else expensesBank += amt;
  }

  return {
    month,
    expected: paiseToMoneyString(expected),
    pendingForMonth: paiseToMoneyString(pendingForMonth),
    totalPending: paiseToMoneyString(totalPending),
    collectedCash: paiseToMoneyString(collectedCash),
    collectedBank: paiseToMoneyString(collectedBank),
    collected: paiseToMoneyString(collectedCash + collectedBank),
    otherIncomeCash: paiseToMoneyString(otherIncomeCash),
    otherIncomeBank: paiseToMoneyString(otherIncomeBank),
    otherIncome: paiseToMoneyString(otherIncomeCash + otherIncomeBank),
    expensesCash: paiseToMoneyString(expensesCash),
    expensesBank: paiseToMoneyString(expensesBank),
    expenses: paiseToMoneyString(expensesCash + expensesBank),
    openingCash: paiseToMoneyString(opening.cash),
    openingBank: paiseToMoneyString(opening.bank),
    openingBalance: paiseToMoneyString(opening.cash + opening.bank),
    closingCash: paiseToMoneyString(closing.cash),
    closingBank: paiseToMoneyString(closing.bank),
    closingBalance: paiseToMoneyString(closing.cash + closing.bank),
    availableCash: paiseToMoneyString(available.cash),
    availableBank: paiseToMoneyString(available.bank),
    availableBalance: paiseToMoneyString(available.cash + available.bank),
  };
}
