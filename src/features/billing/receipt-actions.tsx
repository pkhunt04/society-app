"use client";

import Link from "next/link";
import { ArrowLeft, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

export function ReceiptActions({
  backHref = "/admin/payments",
}: {
  backHref?: string;
}) {
  return (
    <div className="mb-4 flex items-center justify-between gap-2 print:hidden">
      <Link
        href={backHref}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        Back to payments
      </Link>
      <Button type="button" onClick={() => window.print()}>
        <Printer className="mr-2 size-4" />
        Print receipt
      </Button>
    </div>
  );
}
