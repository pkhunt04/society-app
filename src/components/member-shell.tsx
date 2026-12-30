import Link from "next/link";
import { ArrowRightLeft, Home } from "lucide-react";
import { LogoutButton } from "@/features/auth/logout-button";

type MemberShellProps = {
  fullName: string;
  flatNumber: string | null;
  isAdmin: boolean;
  children: React.ReactNode;
};

export function MemberShell({
  fullName,
  flatNumber,
  isAdmin,
  children,
}: MemberShellProps) {
  return (
    <div className="flex min-h-screen flex-1 flex-col bg-background text-foreground">
      <header className="flex items-center justify-between border-b border-border bg-card px-4 py-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">
            {flatNumber ? `Flat ${flatNumber}` : "Resident Portal"}
          </p>
          <p className="truncate text-xs text-muted-foreground">{fullName}</p>
        </div>
        <LogoutButton variant="ghost" />
      </header>

      <main className="flex-1 p-4 pb-24 sm:p-6 sm:pb-24">{children}</main>

      {/* Mobile-first bottom navigation */}
      <nav
        aria-label="Member navigation"
        className="fixed inset-x-0 bottom-0 z-10 border-t border-border bg-card px-4 py-2"
      >
        <div className="mx-auto flex max-w-md items-center justify-around gap-2">
          <Link
            href="/member"
            className="flex flex-1 flex-col items-center gap-1 rounded-md px-3 py-1.5 text-xs font-medium text-foreground"
          >
            <Home className="size-4" />
            Home
          </Link>

          {isAdmin ? (
            <Link
              href="/admin"
              className="flex flex-1 flex-col items-center gap-1 rounded-md px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              <ArrowRightLeft className="size-4" />
              Admin view
            </Link>
          ) : null}
        </div>
      </nav>
    </div>
  );
}
