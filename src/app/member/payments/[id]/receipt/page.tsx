import { Suspense } from "react";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ReceiptActions } from "@/features/billing/receipt-actions";
import { PAYMENT_METHOD_LABELS } from "@/features/billing/validation";
import { getMemberReceiptById } from "@/features/dashboard/queries";
import { requireMemberAccess } from "@/lib/auth/session";
import { formatInr } from "@/lib/money";

type Props = {
  params: Promise<{ id: string }>;
};

function getCurrentMonthKolkata() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
  }).format(new Date());
}

async function MemberReceiptContent({ params }: Props) {
  await requireMemberAccess();
  const { id } = await params;

  const receipt = await getMemberReceiptById(id, getCurrentMonthKolkata());
  if (!receipt) {
    notFound();
  }

  return (
    <div className="mx-auto max-w-2xl">
      <ReceiptActions backHref="/member/payments" />

      <Card className="print:border-none print:shadow-none">
        <CardHeader className="border-b border-border pb-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <CardTitle className="text-xl">{receipt.societyName}</CardTitle>
              <p className="text-sm text-muted-foreground">
                Maintenance Payment Receipt
              </p>
            </div>
            <Badge
              variant={receipt.status === "void" ? "destructive" : "default"}
            >
              {receipt.status === "void" ? "VOID" : "ACTIVE"}
            </Badge>
          </div>
        </CardHeader>

        <CardContent className="space-y-6 pt-6 text-sm">
          {receipt.status === "void" && receipt.voidReason ? (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-destructive">
              <strong>Voided:</strong> {receipt.voidReason}
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-xs text-muted-foreground">Receipt No.</p>
              <p className="font-semibold">{receipt.receiptNo}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Payment Date</p>
              <p className="font-medium">{receipt.paidOn}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Flat</p>
              <p className="font-semibold">{receipt.flatNumber}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Method</p>
              <p className="font-medium">
                {PAYMENT_METHOD_LABELS[receipt.method]}
              </p>
            </div>
            {receipt.referenceNo ? (
              <div className="col-span-2">
                <p className="text-xs text-muted-foreground">Reference No.</p>
                <p className="font-medium">{receipt.referenceNo}</p>
              </div>
            ) : null}
          </div>

          <div className="rounded-md border border-border bg-muted/40 p-4">
            <p className="text-xs text-muted-foreground">Amount Paid</p>
            <p className="text-2xl font-semibold">
              {formatInr(receipt.amount)}
            </p>
          </div>

          <div>
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Allocations
            </h2>
            {receipt.allocations.length === 0 ? (
              <p className="text-muted-foreground">
                No dues allocated (kept as advance).
              </p>
            ) : (
              <div className="divide-y divide-border rounded-md border border-border">
                {receipt.allocations.map((alloc, index) => (
                  <div
                    key={`${alloc.period}-${alloc.type}-${index}`}
                    className={`flex items-center justify-between px-3 py-2 ${
                      alloc.isReversed
                        ? "text-muted-foreground line-through"
                        : ""
                    }`}
                  >
                    <span>
                      {alloc.period.slice(0, 7)} ({alloc.type})
                      {alloc.isReversed ? " — reversed" : ""}
                    </span>
                    <span className="font-medium">
                      {formatInr(alloc.amount)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4 border-t border-border pt-4">
            <div>
              <p className="text-xs text-muted-foreground">
                Allocated (active)
              </p>
              <p className="font-medium">
                {formatInr(receipt.allocatedActiveTotal)}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Advance remaining</p>
              <p className="font-medium">
                {formatInr(receipt.advanceRemaining)}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export default function MemberPaymentReceiptPage({ params }: Props) {
  return (
    <Suspense
      fallback={<p className="text-sm text-muted-foreground">Loading...</p>}
    >
      <MemberReceiptContent params={params} />
    </Suspense>
  );
}
