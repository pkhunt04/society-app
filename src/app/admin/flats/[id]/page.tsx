import { Suspense } from "react";
import { notFound } from "next/navigation";
import { FlatDetailClient } from "@/features/flats/flat-detail-client";
import { getFlatDetail } from "@/features/flats/queries";
import { requireAdmin } from "@/lib/auth/session";

type FlatDetailPageProps = {
  params: Promise<{ id: string }>;
};

async function FlatDetailContent({ params }: FlatDetailPageProps) {
  await requireAdmin();
  const { id } = await params;

  const flat = await getFlatDetail(id);
  if (!flat) {
    notFound();
  }

  return <FlatDetailClient flat={flat} />;
}

export default function AdminFlatDetailPage({ params }: FlatDetailPageProps) {
  return (
    <Suspense
      fallback={<p className="text-sm text-muted-foreground">Loading...</p>}
    >
      <FlatDetailContent params={params} />
    </Suspense>
  );
}
