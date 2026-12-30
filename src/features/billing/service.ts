import { moneyToPaise, paiseToMoneyString } from "../../lib/money";
import type { PaymentMethod } from "./validation";

export type ChargeRow = {
  id: string;
  flatId: string;
  period: string;
  type: "monthly" | "arrears";
  amountPaise: bigint;
  dueDate: string;
  createdAtSeq: number;
};

export type PaymentRow = {
  id: string;
  flatId: string;
  amountPaise: bigint;
  paidOn: string;
  method: PaymentMethod;
  receiptNo: string;
  status: "active" | "void";
  voidReason: string | null;
  requestId: string;
  createdAtSeq: number;
};

export type AllocationRow = {
  id: string;
  paymentId: string;
  chargeId: string;
  amountPaise: bigint;
  isReversed: boolean;
};

/**
 * Pure reference implementation of the exact SQL allocation rules
 * (used for unit testing allocation edge cases using BigInt paise — no floats).
 */
export class InMemoryBillingLedger {
  dueDay: number | null = null;
  flats = new Map<string, { id: string; flatNumber: string; monthlyAmountPaise: bigint; isActive: boolean }>();
  charges: ChargeRow[] = [];
  payments: PaymentRow[] = [];
  allocations: AllocationRow[] = [];
  private seq = 1;
  private receiptSeq = 1;
  private flatLocks = new Set<string>();

  private async withFlatLock<T>(flatId: string, fn: () => T): Promise<T> {
    while (this.flatLocks.has(flatId)) {
      await Promise.resolve();
    }
    this.flatLocks.add(flatId);
    try {
      return fn();
    } finally {
      this.flatLocks.delete(flatId);
    }
  }

  private applyFlatAdvance(flatId: string): bigint {
    let totalAllocated = BigInt(0);

    const activePayments = this.payments
      .filter((p) => p.flatId === flatId && p.status === "active")
      .sort((a, b) => a.paidOn.localeCompare(b.paidOn) || a.createdAtSeq - b.createdAtSeq);

    const flatCharges = this.charges
      .filter((c) => c.flatId === flatId)
      .sort(
        (a, b) =>
          a.dueDate.localeCompare(b.dueDate) ||
          a.period.localeCompare(b.period) ||
          (a.type === "arrears" ? 0 : 1) - (b.type === "arrears" ? 0 : 1) ||
          a.createdAtSeq - b.createdAtSeq,
      );

    for (const payment of activePayments) {
      const alreadyAllocated = this.allocations
        .filter((a) => a.paymentId === payment.id && !a.isReversed)
        .reduce((acc, a) => acc + a.amountPaise, BigInt(0));

      let payRemaining = payment.amountPaise - alreadyAllocated;
      if (payRemaining <= BigInt(0)) continue;

      for (const charge of flatCharges) {
        if (payRemaining <= BigInt(0)) break;

        const chargeAllocated = this.allocations
          .filter((a) => a.chargeId === charge.id && !a.isReversed)
          .reduce((acc, a) => acc + a.amountPaise, BigInt(0));

        const chargeRemaining = charge.amountPaise - chargeAllocated;
        if (chargeRemaining <= BigInt(0)) continue;

        const allocAmount = payRemaining < chargeRemaining ? payRemaining : chargeRemaining;
        this.allocations.push({
          id: `alloc-${this.seq++}`,
          paymentId: payment.id,
          chargeId: charge.id,
          amountPaise: allocAmount,
          isReversed: false,
        });

        payRemaining -= allocAmount;
        totalAllocated += allocAmount;
      }
    }

    return totalAllocated;
  }

  private assertAdmin(role: string, isActive: boolean) {
    if (role !== "admin" || !isActive) {
      throw new Error("Only an active admin can perform this action.");
    }
  }

  async generateMonthlyCharges(actor: { role: string; isActive: boolean }, monthIso: string) {
    this.assertAdmin(actor.role, actor.isActive);
    if (this.dueDay === null) {
      throw new Error("Set the due day in Society Settings before generating charges.");
    }

    const period = `${monthIso.slice(0, 7)}-01`;
    const dueDate = `${monthIso.slice(0, 7)}-${String(this.dueDay).padStart(2, "0")}`;
    let createdCount = 0;
    let skippedCount = 0;

    for (const flat of this.flats.values()) {
      if (!flat.isActive) continue;
      await this.withFlatLock(flat.id, () => {
        const exists = this.charges.some(
          (c) => c.flatId === flat.id && c.period === period && c.type === "monthly",
        );
        if (exists) {
          skippedCount += 1;
          return;
        }
        this.charges.push({
          id: `chg-${this.seq++}`,
          flatId: flat.id,
          period,
          type: "monthly",
          amountPaise: flat.monthlyAmountPaise,
          dueDate,
          createdAtSeq: this.seq,
        });
        createdCount += 1;
        this.applyFlatAdvance(flat.id);
      });
    }

    return { period, dueDate, createdCount, skippedCount };
  }

  async addArrears(
    actor: { role: string; isActive: boolean },
    input: { flatId: string; amount: string; asOfDate: string },
  ) {
    this.assertAdmin(actor.role, actor.isActive);
    const amountPaise = moneyToPaise(input.amount);
    if (amountPaise <= BigInt(0)) {
      throw new Error("Arrears amount must be greater than 0.");
    }
    const period = `${input.asOfDate.slice(0, 7)}-01`;

    return this.withFlatLock(input.flatId, () => {
      const exists = this.charges.some(
        (c) => c.flatId === input.flatId && c.period === period && c.type === "arrears",
      );
      if (exists) {
        throw new Error("Arrears for this flat and month already exist.");
      }
      const charge: ChargeRow = {
        id: `chg-${this.seq++}`,
        flatId: input.flatId,
        period,
        type: "arrears",
        amountPaise,
        dueDate: input.asOfDate,
        createdAtSeq: this.seq,
      };
      this.charges.push(charge);
      this.applyFlatAdvance(input.flatId);
      return charge;
    });
  }

  async recordPayment(
    actor: { role: string; isActive: boolean },
    input: {
      flatId: string;
      amount: string;
      paidOn: string;
      method: PaymentMethod;
      requestId: string;
    },
  ) {
    this.assertAdmin(actor.role, actor.isActive);
    const amountPaise = moneyToPaise(input.amount);
    if (amountPaise <= BigInt(0)) {
      throw new Error("Payment amount must be greater than 0.");
    }

    return this.withFlatLock(input.flatId, () => {
      const existing = this.payments.find((p) => p.requestId === input.requestId);
      if (existing) {
        const allocated = this.allocations
          .filter((a) => a.paymentId === existing.id && !a.isReversed)
          .reduce((acc, a) => acc + a.amountPaise, BigInt(0));
        return {
          paymentId: existing.id,
          receiptNo: existing.receiptNo,
          allocatedAmount: paiseToMoneyString(allocated),
          advanceRemaining: paiseToMoneyString(existing.amountPaise - allocated),
          duplicate: true,
        };
      }

      const receiptNo = `RCP-${String(this.receiptSeq++).padStart(6, "0")}`;
      const payment: PaymentRow = {
        id: `pay-${this.seq++}`,
        flatId: input.flatId,
        amountPaise,
        paidOn: input.paidOn,
        method: input.method,
        receiptNo,
        status: "active",
        voidReason: null,
        requestId: input.requestId,
        createdAtSeq: this.seq,
      };
      this.payments.push(payment);
      this.applyFlatAdvance(input.flatId);

      const allocated = this.allocations
        .filter((a) => a.paymentId === payment.id && !a.isReversed)
        .reduce((acc, a) => acc + a.amountPaise, BigInt(0));

      return {
        paymentId: payment.id,
        receiptNo,
        allocatedAmount: paiseToMoneyString(allocated),
        advanceRemaining: paiseToMoneyString(payment.amountPaise - allocated),
        duplicate: false,
      };
    });
  }

  async voidPayment(
    actor: { role: string; isActive: boolean },
    input: { paymentId: string; reason: string },
  ) {
    this.assertAdmin(actor.role, actor.isActive);
    if (!input.reason.trim()) {
      throw new Error("A reason is required to void a payment.");
    }
    const target = this.payments.find((p) => p.id === input.paymentId);
    if (!target) throw new Error("Payment not found.");

    return this.withFlatLock(target.flatId, () => {
      if (target.status === "void") throw new Error("This payment is already void.");
      target.status = "void";
      target.voidReason = input.reason.trim();

      const flatPaymentIds = new Set(
        this.payments.filter((p) => p.flatId === target.flatId).map((p) => p.id),
      );
      for (const alloc of this.allocations) {
        if (flatPaymentIds.has(alloc.paymentId) && !alloc.isReversed) {
          alloc.isReversed = true;
        }
      }

      const replayed = this.applyFlatAdvance(target.flatId);
      return {
        paymentId: target.id,
        replayedAllocated: paiseToMoneyString(replayed),
      };
    });
  }

  getFlatSummary(flatId: string) {
    const charges = this.charges
      .filter((c) => c.flatId === flatId)
      .map((c) => {
        const paidPaise = this.allocations
          .filter((a) => a.chargeId === c.id && !a.isReversed)
          .reduce((acc, a) => acc + a.amountPaise, BigInt(0));
        const pendingPaise = c.amountPaise - paidPaise;
        const status =
          paidPaise >= c.amountPaise
            ? "paid"
            : paidPaise > BigInt(0)
              ? "partially_paid"
              : "unpaid";
        return {
          period: c.period,
          type: c.type,
          amount: paiseToMoneyString(c.amountPaise),
          paid: paiseToMoneyString(paidPaise),
          pending: paiseToMoneyString(pendingPaise),
          status,
        };
      });

    const advancePaise = this.payments
      .filter((p) => p.flatId === flatId && p.status === "active")
      .reduce((acc, p) => {
        const alloc = this.allocations
          .filter((a) => a.paymentId === p.id && !a.isReversed)
          .reduce((s, a) => s + a.amountPaise, BigInt(0));
        return acc + (p.amountPaise - alloc);
      }, BigInt(0));

    return {
      charges,
      advance: paiseToMoneyString(advancePaise),
    };
  }
}
