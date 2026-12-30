import { Suspense } from "react";
import { SettingsForm } from "@/features/billing/settings-form";
import { getSocietySettings } from "@/features/billing/queries";
import { requireAdmin } from "@/lib/auth/session";

async function SettingsContent() {
  await requireAdmin();
  const settings = await getSocietySettings();
  return <SettingsForm settings={settings} />;
}

export default function AdminSettingsPage() {
  return (
    <Suspense
      fallback={<p className="text-sm text-muted-foreground">Loading...</p>}
    >
      <SettingsContent />
    </Suspense>
  );
}
