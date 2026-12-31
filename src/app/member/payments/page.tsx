import Link from "next/link";
import { Suspense } from "react";
import { Printer } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { PAYMENT_METHOD_LABELS } from "@/features/billing/validation";
import { getMemberOwnPayments } from "@/features/dashboard/queries";
import { requireMemberAccess } from "@/lib/auth/session";
import { formatInr } from "@/lib/money";

async function MemberPaymentsContent() {
  await requireMemberAccess();
  const payments = await getMemberOwnPayments();

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">My Payments</h1>
        <p className="text-sm text-muted-foreground">
          Payments recorded for your flat since your move-in date.
        </p>
      </div>

      {payments.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No payments recorded yet.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {payments.map((p) => (
            <Card key={p.id}>
              <CardContent className="flex flex-col gap-3 pt-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{p.receiptNo}</span>
                    <Badge
                      variant={p.status === "void" ? "secondary" : "default"}
                    >
                      {p.status === "void" ? "Void" : "Active"}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {p.paidOn} · {PAYMENT_METHOD_LABELS[p.method]}
                    {p.referenceNo ? ` · Ref: ${p.referenceNo}` : ""}
                  </p>
                  {p.status === "void" && p.voidReason ? (
                    <p className="text-xs text-destructive">
                      Void reason: {p.voidReason}
                    </p>
                  ) : null}
                </div>

                <div className="flex items-center justify-between gap-3 sm:justify-end">
                  <span
                    className={`font-semibold ${
                      p.status === "void"
                        ? "text-muted-foreground line-through"
                        : ""
                    }`}
                  >
                    {formatInr(p.amount)}
                  </span>
                  <Link
                    href={`/member/payments/${p.id}/receipt`}
                    className={buttonVariants({
                      variant: "outline",
                      size: "sm",
                    })}
                  >
                    <Printer className="mr-1.5 size-3.5" />
                    Receipt
                  </Link>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

export default function MemberPaymentsPage() {
  return (
    <Suspense
      fallback={<p className="text-sm text-muted-foreground">Loading...</p>}
    >
      <MemberPaymentsContent />
    </Suspense>
  );
}
