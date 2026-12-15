"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  ArrowLeftRight,
  BarChart3,
  Bookmark,
  Briefcase,
  CheckSquare,
  FileSpreadsheet,
  KeyRound,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  ShieldCheck,
  Sun,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/components/auth-context";
import { useTheme } from "@/components/theme-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/primitives";
import { formatRoleLabel } from "@/lib/format-ui";
import { cn } from "@/lib/utils";

interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  visible: boolean;
}

export function TerminalShell({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading, hasPermission, refreshUser } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [pwModalOpen, setPwModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [savingPw, setSavingPw] = useState(false);

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/login");
    }
  }, [loading, user, router]);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    await refreshUser();
    router.replace("/login");
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setSavingPw(true);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message ?? "Failed to update password");
      toast.success("Password updated successfully");
      setPwModalOpen(false);
      setCurrentPassword("");
      setNewPassword("");
      await refreshUser();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Password change failed");
    } finally {
      setSavingPw(false);
    }
  }

  if (loading || !user) {
    return (
      <div className="flex min-h-screen bg-background p-6">
        <div className="mx-auto w-full max-w-6xl space-y-4">
          <Skeleton className="h-10 w-64" />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
          </div>
          <Skeleton className="h-96 w-full" />
        </div>
      </div>
    );
  }

  const navItems: NavItem[] = [
    {
      label: "Global Pool",
      href: "/dashboard",
      icon: LayoutDashboard,
      visible: hasPermission("portfolio:view_all"),
    },
    {
      label: "My Portfolio",
      href: "/portfolio",
      icon: Briefcase,
      visible: hasPermission("portfolio:view_own"),
    },
    {
      label: "Holdings",
      href: "/holdings",
      icon: BarChart3,
      visible: hasPermission("portfolio:view_own") || hasPermission("portfolio:view_all"),
    },
    {
      label: "Watchlist",
      href: "/watchlist",
      icon: Bookmark,
      visible: hasPermission("watchlist:view"),
    },
    {
      label: "Transactions",
      href: "/transactions",
      icon: ArrowLeftRight,
      visible: hasPermission("transactions:view_own") || hasPermission("transactions:view_all"),
    },
    {
      label: "Wallets & Deposits",
      href: "/wallets",
      icon: Wallet,
      visible: hasPermission("wallets:view_own") || hasPermission("wallets:view_all"),
    },
    {
      label: "Withdrawals",
      href: "/withdrawals",
      icon: CheckSquare,
      visible: hasPermission("withdrawals:view_all") || hasPermission("withdrawals:request_own"),
    },
    {
      label: "User Management",
      href: "/users",
      icon: Users,
      visible: hasPermission("users:view_all"),
    },
    {
      label: "Audit Logs",
      href: "/audit-logs",
      icon: Activity,
      visible:
        hasPermission("audit:view_all") ||
        hasPermission("audit:view_portfolio") ||
        hasPermission("audit:view_own"),
    },
    {
      label: "Reports & Export",
      href: "/reports",
      icon: FileSpreadsheet,
      visible: hasPermission("reports:view_own") || hasPermission("reports:view_all"),
    },
  ].filter((item) => item.visible);

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between">
      <div>
        <div className="flex items-center gap-2.5 border-b border-border px-4 py-3.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <Landmark className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-xs font-bold tracking-wider uppercase">Meridian Pool</p>
            <p className="truncate text-[10px] text-muted-foreground">Portfolio Terminal</p>
          </div>
        </div>

        <div className="px-3 py-3">
          <div className="mb-2 px-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Navigation
          </div>
          <nav className="space-y-0.5">
            {navItems.map((item) => {
              const active =
                pathname === item.href ||
                (item.href !== "/dashboard" && pathname.startsWith(`${item.href}/`));
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className={cn(
                    "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-medium transition-colors",
                    active
                      ? "bg-primary/15 text-primary"
                      : "text-muted-foreground hover:bg-accent hover:text-foreground"
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>
      </div>

      <div className="border-t border-border p-3">
        <div className="mb-2.5 rounded-md border border-border bg-muted/40 p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-xs font-semibold">{user.fullName}</span>
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-primary" />
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1">
            <span className="font-mono text-[10px] text-muted-foreground">@{user.username}</span>
            {user.roles.map((r) => (
              <Badge key={r} variant="secondary" className="text-[10px]">
                {formatRoleLabel(r)}
              </Badge>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="flex-1 justify-start"
            onClick={() => setPwModalOpen(true)}
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span>Password</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={toggleTheme}
            title={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
          >
            {theme === "dark" ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={handleLogout}
            title="Sign Out"
          >
            <LogOut className="h-3.5 w-3.5 text-destructive" />
          </Button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      {/* Desktop Sidebar */}
      <aside className="hidden w-60 shrink-0 border-r border-border bg-card lg:block">
        <div className="sticky top-0 h-screen overflow-y-auto">{sidebarContent}</div>
      </aside>

      {/* Mobile Sidebar Overlay */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/60" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 w-64 border-r border-border bg-card">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-3 rounded p-1 text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 lg:px-6">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="rounded-md border border-border p-1.5 text-muted-foreground hover:text-foreground lg:hidden"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-base font-semibold tracking-tight">{title}</h1>
                  <Badge variant="inr" className="hidden sm:inline-flex font-mono text-[10px]">
                    INR Wallet
                  </Badge>
                  <Badge variant="usd" className="hidden sm:inline-flex font-mono text-[10px]">
                    USD Wallet
                  </Badge>
                </div>
                {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
              </div>
            </div>
            {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
          </div>
          {user.mustResetPassword && (
            <div className="flex items-center justify-between border-t border-amber-500/30 bg-amber-500/10 px-4 py-1.5 text-xs text-amber-500 lg:px-6">
              <span>Your account requires a password update before continuing normal operations.</span>
              <Button size="sm" variant="outline" onClick={() => setPwModalOpen(true)}>
                Update Password
              </Button>
            </div>
          )}
        </header>

        <main className="flex-1 p-4 lg:p-6">{children}</main>
      </div>

      {/* Change Password Dialog */}
      <Dialog open={pwModalOpen} onOpenChange={setPwModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Update Account Password</DialogTitle>
            <DialogDescription>
              Passwords must be at least 8 characters. All password changes are logged in the audit trail.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleChangePassword} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="current-pw">Current Password</Label>
              <Input
                id="current-pw"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-pw">New Password (min 8 chars)</Label>
              <Input
                id="new-pw"
                type="password"
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setPwModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={savingPw}>
                {savingPw ? "Updating..." : "Save Password"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
