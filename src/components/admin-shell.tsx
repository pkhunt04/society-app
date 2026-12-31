"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  ArrowLeftRight,
  ArrowRightLeft,
  Bell,
  Building2,
  CalendarCheck,
  CreditCard,
  FileBarChart,
  LayoutDashboard,
  Lock,
  Megaphone,
  Menu,
  Receipt,
  Settings,
  Wallet,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { LogoutButton } from "@/features/auth/logout-button";

type AdminShellProps = {
  fullName: string;
  canSwitchToMember: boolean;
  unreadCount: number;
  children: React.ReactNode;
};

export function AdminShell({
  fullName,
  canSwitchToMember,
  unreadCount,
  children,
}: AdminShellProps) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);

  const linkClass = (active: boolean) =>
    `flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium ${
      active
        ? "bg-muted text-foreground"
        : "text-muted-foreground hover:bg-muted hover:text-foreground"
    }`;

  const navLinks = (
    <nav className="flex flex-col gap-1">
      <Link
        href="/admin"
        onClick={() => setMenuOpen(false)}
        className={linkClass(pathname === "/admin")}
      >
        <LayoutDashboard className="size-4" />
        Dashboard
      </Link>

      <Link
        href="/admin/flats"
        onClick={() => setMenuOpen(false)}
        className={linkClass(pathname.startsWith("/admin/flats"))}
      >
        <Building2 className="size-4" />
        Flats
      </Link>

      <Link
        href="/admin/charges"
        onClick={() => setMenuOpen(false)}
        className={linkClass(pathname.startsWith("/admin/charges"))}
      >
        <CalendarCheck className="size-4" />
        Charges
      </Link>

      <Link
        href="/admin/payments"
        onClick={() => setMenuOpen(false)}
        className={linkClass(pathname.startsWith("/admin/payments"))}
      >
        <CreditCard className="size-4" />
        Payments
      </Link>

      <Link
        href="/admin/expenses"
        onClick={() => setMenuOpen(false)}
        className={linkClass(pathname.startsWith("/admin/expenses"))}
      >
        <Receipt className="size-4" />
        Expenses
      </Link>

      <Link
        href="/admin/other-income"
        onClick={() => setMenuOpen(false)}
        className={linkClass(pathname.startsWith("/admin/other-income"))}
      >
        <Wallet className="size-4" />
        Other income
      </Link>

      <Link
        href="/admin/transfers"
        onClick={() => setMenuOpen(false)}
        className={linkClass(pathname.startsWith("/admin/transfers"))}
      >
        <ArrowLeftRight className="size-4" />
        Transfers
      </Link>

      <Link
        href="/admin/reports"
        onClick={() => setMenuOpen(false)}
        className={linkClass(pathname.startsWith("/admin/reports"))}
      >
        <FileBarChart className="size-4" />
        Reports
      </Link>

      <Link
        href="/admin/closing"
        onClick={() => setMenuOpen(false)}
        className={linkClass(pathname.startsWith("/admin/closing"))}
      >
        <Lock className="size-4" />
        Month closing
      </Link>

      <Link
        href="/admin/announcements"
        onClick={() => setMenuOpen(false)}
        className={linkClass(pathname.startsWith("/admin/announcements"))}
      >
        <Megaphone className="size-4" />
        Announcements
      </Link>

      <Link
        href="/admin/notifications"
        onClick={() => setMenuOpen(false)}
        className={linkClass(pathname.startsWith("/admin/notifications"))}
      >
        <Bell className="size-4" />
        <span className="flex-1">Notifications</span>
        {unreadCount > 0 ? (
          <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">
            {unreadCount}
          </span>
        ) : null}
      </Link>

      <Link
        href="/admin/settings"
        onClick={() => setMenuOpen(false)}
        className={linkClass(pathname.startsWith("/admin/settings"))}
      >
        <Settings className="size-4" />
        Settings
      </Link>

      {canSwitchToMember ? (
        <Link
          href="/member"
          onClick={() => setMenuOpen(false)}
          className={linkClass(false)}
        >
          <ArrowRightLeft className="size-4" />
          Member view
        </Link>
      ) : null}
    </nav>
  );

  return (
    <div className="flex min-h-screen flex-1 bg-background text-foreground">
      {/* Desktop sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-border bg-card p-4 md:flex print:hidden">
        <div className="mb-6">
          <p className="text-base font-semibold">Society Admin</p>
          <p className="truncate text-xs text-muted-foreground">{fullName}</p>
        </div>

        <div className="flex-1">{navLinks}</div>

        <div className="border-t border-border pt-4">
          <LogoutButton className="w-full justify-start" variant="ghost" />
        </div>
      </aside>

      {/* Main area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile header */}
        <header className="flex items-center justify-between border-b border-border bg-card px-4 py-3 md:hidden print:hidden">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">Society Admin</p>
            <p className="truncate text-xs text-muted-foreground">{fullName}</p>
          </div>
          <div className="flex items-center gap-1">
            <Link
              href="/admin/notifications"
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
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={menuOpen ? "Close menu" : "Open menu"}
              onClick={() => setMenuOpen((prev) => !prev)}
            >
              {menuOpen ? <X className="size-5" /> : <Menu className="size-5" />}
            </Button>
          </div>
        </header>

        {/* Mobile drawer menu */}
        {menuOpen ? (
          <div className="border-b border-border bg-card px-4 py-3 md:hidden print:hidden">
            {navLinks}
            <div className="mt-3 border-t border-border pt-3">
              <LogoutButton className="w-full justify-start" variant="ghost" />
            </div>
          </div>
        ) : null}

        <main className="flex-1 p-4 sm:p-6 print:p-0">{children}</main>
      </div>
    </div>
  );
}
