import { Suspense } from "react";
import { ChargesClient } from "@/features/billing/charges-client";
import {
  getActiveFlatsOptions,
  getAdminMonthSummary,
  getSocietySettings,
} from "@/features/billing/queries";
import { normalizeMonthInput } from "@/features/billing/validation";
import { requireAdmin } from "@/lib/auth/session";

type ChargesPageProps = {
  searchParams: Promise<{ month?: string }>;
};

function getCurrentMonthKolkata(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
  }).format(new Date());
}

async function ChargesContent({ searchParams }: ChargesPageProps) {
  await requireAdmin();
  const params = await searchParams;
  const monthIso =
    normalizeMonthInput(params.month ?? "") ?? `${getCurrentMonthKolkata()}-01`;
  const selectedMonth = monthIso.slice(0, 7);

  const [settings, summary, activeFlats] = await Promise.all([
    getSocietySettings(),
    getAdminMonthSummary(monthIso),
    getActiveFlatsOptions(),
  ]);

  return (
    <ChargesClient
      selectedMonth={selectedMonth}
      dueDay={settings ? Number(settings.dueDay) : null}
      summary={summary}
      activeFlats={activeFlats}
    />
  );
}

export default function AdminChargesPage({ searchParams }: ChargesPageProps) {
  return (
    <div className="mx-auto max-w-5xl">
      <Suspense
        fallback={<p className="text-sm text-muted-foreground">Loading...</p>}
      >
        <ChargesContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
