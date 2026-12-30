import { Suspense } from "react";
import { PaymentsClient } from "@/features/billing/payments-client";
import {
  getActiveFlatsOptions,
  getPaymentHistory,
} from "@/features/billing/queries";
import { requireAdmin } from "@/lib/auth/session";

function getTodayKolkata(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

async function PaymentsContent() {
  await requireAdmin();
  const [activeFlats, history] = await Promise.all([
    getActiveFlatsOptions(),
    getPaymentHistory(),
  ]);

  return (
    <PaymentsClient
      activeFlats={activeFlats}
      history={history}
      todayKolkata={getTodayKolkata()}
    />
  );
}

export default function AdminPaymentsPage() {
  return (
    <div className="mx-auto max-w-5xl">
      <Suspense
        fallback={<p className="text-sm text-muted-foreground">Loading...</p>}
      >
        <PaymentsContent />
      </Suspense>
    </div>
  );
}
