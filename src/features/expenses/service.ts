import { sumMoneyStrings } from "../../lib/money";
import {
  validateCategoryName,
  validateExpenseInput,
  validateOtherIncomeInput,
  validateVoidReason,
} from "./validation";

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

/**
 * Sum amounts of active entries only (voided entries are excluded).
 * Uses BigInt paise via sumMoneyStrings — zero floating-point math.
 */
export function calculateActiveTotal(
  items: Array<{ amount: string | number; status: "active" | "void" }>,
): string {
  const activeAmounts = items
    .filter((item) => item.status === "active")
    .map((item) => item.amount);
  return sumMoneyStrings(activeAmounts);
}

/**
 * Filter entries visible to a member: active entries only.
 */
export function filterExpensesForMember<T extends { status: "active" | "void" }>(
  items: T[],
): T[] {
  return items.filter((item) => item.status === "active");
}

/**
 * Decide whether a caller may receive a signed URL for an expense bill.
 */
export function checkBillAccess(input: {
  actor: Actor | null;
  expenseStatus: "active" | "void";
  currentReceiptPath: string | null;
  requestedPath: string;
  historicalPaths: string[];
}): { allowed: true } | { allowed: false; status: 401 | 403 | 404; error: string } {
  if (!input.actor) {
    return { allowed: false, status: 401, error: "Authentication required." };
  }

  if (!input.actor.isActive) {
    return { allowed: false, status: 403, error: "Account is inactive." };
  }

  if (input.actor.mustChangePassword) {
    return { allowed: false, status: 403, error: "Password change required." };
  }

  if (input.actor.role === "admin") {
    const isKnownPath =
      input.requestedPath === input.currentReceiptPath ||
      input.historicalPaths.includes(input.requestedPath);
    if (!isKnownPath) {
      return { allowed: false, status: 404, error: "Bill file not found." };
    }
    return { allowed: true };
  }

  // Members may view ONLY the current bill of an ACTIVE expense.
  if (input.expenseStatus !== "active") {
    return { allowed: false, status: 403, error: "Bill is not available." };
  }

  if (!input.currentReceiptPath || input.requestedPath !== input.currentReceiptPath) {
    return { allowed: false, status: 403, error: "Bill is not available." };
  }

  return { allowed: true };
}

export function guardCategoryAction(actor: Actor | null, name: string) {
  const authError = assertActiveAdmin(actor);
  if (authError) return { ok: false as const, error: authError };
  return validateCategoryName(name);
}

export function guardCreateExpenseAction(
  actor: Actor | null,
  input: Parameters<typeof validateExpenseInput>[0],
) {
  const authError = assertActiveAdmin(actor);
  if (authError) return { ok: false as const, error: authError };
  return validateExpenseInput(input, false);
}

export function guardUpdateExpenseAction(
  actor: Actor | null,
  input: Parameters<typeof validateExpenseInput>[0],
) {
  const authError = assertActiveAdmin(actor);
  if (authError) return { ok: false as const, error: authError };
  return validateExpenseInput(input, true);
}

export function guardVoidAction(actor: Actor | null, reason: string) {
  const authError = assertActiveAdmin(actor);
  if (authError) return { ok: false as const, error: authError };
  return validateVoidReason(reason);
}

export function guardCreateOtherIncomeAction(
  actor: Actor | null,
  input: Parameters<typeof validateOtherIncomeInput>[0],
) {
  const authError = assertActiveAdmin(actor);
  if (authError) return { ok: false as const, error: authError };
  return validateOtherIncomeInput(input, false);
}

export function guardUpdateOtherIncomeAction(
  actor: Actor | null,
  input: Parameters<typeof validateOtherIncomeInput>[0],
) {
  const authError = assertActiveAdmin(actor);
  if (authError) return { ok: false as const, error: authError };
  return validateOtherIncomeInput(input, true);
}
