import { Suspense } from "react";
import { FlatsListClient } from "@/features/flats/flats-list-client";
import { getFlatsList } from "@/features/flats/queries";
import { requireAdmin } from "@/lib/auth/session";

async function FlatsPageContent() {
  await requireAdmin();
  const flats = await getFlatsList();

  return <FlatsListClient flats={flats} />;
}

export default function AdminFlatsPage() {
  return (
    <div className="mx-auto max-w-5xl">
      <Suspense
        fallback={<p className="text-sm text-muted-foreground">Loading...</p>}
      >
        <FlatsPageContent />
      </Suspense>
    </div>
  );
}
