"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowRightLeft,
  BarChart3,
  Bell,
  CreditCard,
  FileBarChart,
  Home,
  Receipt,
} from "lucide-react";
import { LogoutButton } from "@/features/auth/logout-button";

type MemberShellProps = {
  fullName: string;
  flatNumber: string | null;
  isAdmin: boolean;
  unreadCount: number;
  children: React.ReactNode;
};

export function MemberShell({
  fullName,
  flatNumber,
  isAdmin,
  unreadCount,
  children,
}: MemberShellProps) {
  const pathname = usePathname();

  const tabClass = (active: boolean) =>
    `flex flex-1 flex-col items-center gap-1 rounded-md px-1.5 py-1.5 text-[11px] font-medium ${
      active ? "text-foreground" : "text-muted-foreground hover:text-foreground"
    }`;

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-background text-foreground">
      <header className="flex items-center justify-between border-b border-border bg-card px-4 py-3 print:hidden">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">
            {flatNumber ? `Flat ${flatNumber}` : "Resident Portal"}
          </p>
          <p className="truncate text-xs text-muted-foreground">{fullName}</p>
        </div>
        <div className="flex items-center gap-1">
          <Link
            href="/member/notifications"
            aria-label="Notifications"
            className="relative inline-flex size-9 items-center justify-center rounded-md hover:bg-muted"
          >
            <Bell className="size-5" />
            {unreadCount > 0 ? (
              <span className="absolute top-1 right-1 flex min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground">
                {unreadCount > 99 ? "99+" : unreadCount}
              </span>
            ) : null}
          </Link>
          <LogoutButton variant="ghost" />
        </div>
      </header>

      <main className="flex-1 p-4 pb-24 sm:p-6 sm:pb-24 print:p-0">
        {children}
      </main>

      {/* Mobile-first bottom navigation */}
      <nav
        aria-label="Member navigation"
        className="fixed inset-x-0 bottom-0 z-10 border-t border-border bg-card px-2 py-2 print:hidden"
      >
        <div className="mx-auto flex max-w-lg items-center justify-around gap-1">
          <Link href="/member" className={tabClass(pathname === "/member")}>
            <Home className="size-4" />
            Home
          </Link>

          <Link
            href="/member/payments"
            className={tabClass(pathname.startsWith("/member/payments"))}
          >
            <CreditCard className="size-4" />
            Payments
          </Link>

          <Link
            href="/member/summary"
            className={tabClass(pathname.startsWith("/member/summary"))}
          >
            <BarChart3 className="size-4" />
            Summary
          </Link>

          <Link
            href="/member/expenses"
            className={tabClass(pathname.startsWith("/member/expenses"))}
          >
            <Receipt className="size-4" />
            Expenses
          </Link>

          <Link
            href="/member/reports"
            className={tabClass(pathname.startsWith("/member/reports"))}
          >
            <FileBarChart className="size-4" />
            Reports
          </Link>

          {isAdmin ? (
            <Link href="/admin" className={tabClass(false)}>
              <ArrowRightLeft className="size-4" />
              Admin
            </Link>
          ) : null}
        </div>
      </nav>
    </div>
  );
}
