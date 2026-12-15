"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowDownCircle, ArrowUpCircle, DollarSign, IndianRupee, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/components/auth-context";
import { TerminalShell } from "@/components/terminal-shell";
import { CurrencyBadge, PnlText } from "@/components/pnl-display";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Select, Skeleton } from "@/components/ui/primitives";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDateTimeUi, formatMoneyUi } from "@/lib/format-ui";

interface WalletData {
  id: string;
  market: "INDIA" | "US";
  currency: "INR" | "USD";
  cashBalance: string;
  totalDeposited: string;
  totalWithdrawn: string;
}

interface LedgerEntry {
  id: string;
  entryRef: string;
  currency: "INR" | "USD";
  entryType: string;
  amount: string;
  balanceBefore: string;
  balanceAfter: string;
  description: string;
  createdAt: string;
  createdBy: { username: string; fullName: string };
}

interface WalletResponse {
  wallets: WalletData[];
  deposits: Array<{
    id: string;
    transactionRef: string;
    amount: string;
    currency: "INR" | "USD";
    depositDate: string;
    referenceNumber: string | null;
    notes: string | null;
  }>;
  ledger: LedgerEntry[];
}

function WalletsPageContent() {
  const searchParams = useSearchParams();
  const requestedUserId = searchParams.get("userId");

  const { user, hasPermission } = useAuth();
  const canViewAll = hasPermission("wallets:view_all");
  const canDepositOwn = hasPermission("wallets:deposit_own");
  const canDepositAny = hasPermission("wallets:deposit_any");
  const canRequestWithdrawal = hasPermission("withdrawals:request_own");
  const canAdjust = hasPermission("wallets:adjust");

  const [users, setUsers] = useState<Array<{ id: string; username: string; fullName: string }>>([]);
  const [selectedUserId, setSelectedUserId] = useState<string>("");
  const [data, setData] = useState<WalletResponse | null>(null);
  const [loading, setLoading] = useState(true);

  // Deposit dialog
  const [depositCurrency, setDepositCurrency] = useState<"INR" | "USD" | null>(null);
  const [depAmount, setDepAmount] = useState("");
  const [depDate, setDepDate] = useState(() => new Date().toISOString().slice(0, 16));
  const [depRef, setDepRef] = useState("");
  const [depNotes, setDepNotes] = useState("");
  const [submittingDep, setSubmittingDep] = useState(false);

  // Withdrawal request dialog
  const [wdrCurrency, setWdrCurrency] = useState<"INR" | "USD" | null>(null);
  const [wdrAmount, setWdrAmount] = useState("");
  const [wdrReason, setWdrReason] = useState("");
  const [submittingWdr, setSubmittingWdr] = useState(false);

  // Super Admin balance adjustment dialog
  const [adjOpen, setAdjOpen] = useState(false);
  const [adjCurrency, setAdjCurrency] = useState<"INR" | "USD">("INR");
  const [adjAmount, setAdjAmount] = useState("");
  const [adjReason, setAdjReason] = useState("");
  const [submittingAdj, setSubmittingAdj] = useState(false);

  useEffect(() => {
    if (!user) return;
    setSelectedUserId(requestedUserId || user.id);
    if (canViewAll) {
      fetch("/api/users", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : { users: [] }))
        .then((j) => setUsers(j.users ?? []))
        .catch(() => {});
    }
  }, [user, requestedUserId, canViewAll]);

  const loadWallets = useCallback(async () => {
    if (!selectedUserId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/wallets/${selectedUserId}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Failed to load wallets");
      setData(json);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load wallets");
    } finally {
      setLoading(false);
    }
  }, [selectedUserId]);

  useEffect(() => {
    if (selectedUserId) loadWallets();
  }, [selectedUserId, loadWallets]);

  async function handleDeposit(e: React.FormEvent) {
    e.preventDefault();
    if (!depositCurrency) return;
    setSubmittingDep(true);
    try {
      const idempotencyKey =
        typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : undefined;
      const res = await fetch("/api/deposits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: canDepositAny ? selectedUserId : user?.id,
          currency: depositCurrency,
          amount: depAmount,
          depositDate: new Date(depDate).toISOString(),
          referenceNumber: depRef.trim() || undefined,
          notes: depNotes.trim() || undefined,
          idempotencyKey,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Deposit failed");
      toast.success(
        `Credited ${formatMoneyUi(depAmount, depositCurrency)} (${json.deposit.transactionRef})`
      );
      setDepositCurrency(null);
      setDepAmount("");
      setDepRef("");
      setDepNotes("");
      await loadWallets();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Deposit failed");
    } finally {
      setSubmittingDep(false);
    }
  }

  async function handleWithdrawalRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!wdrCurrency) return;
    setSubmittingWdr(true);
    try {
      const idempotencyKey =
        typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : undefined;
      const res = await fetch("/api/withdrawals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currency: wdrCurrency,
          amount: wdrAmount,
          reason: wdrReason,
          idempotencyKey,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Withdrawal request failed");
      toast.success(
        `Withdrawal request ${json.withdrawal.requestRef} submitted for Super Admin approval`
      );
      setWdrCurrency(null);
      setWdrAmount("");
      setWdrReason("");
      await loadWallets();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Withdrawal request failed");
    } finally {
      setSubmittingWdr(false);
    }
  }

  async function handleAdjustment(e: React.FormEvent) {
    e.preventDefault();
    setSubmittingAdj(true);
    try {
      const idempotencyKey =
        typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : undefined;
      const res = await fetch("/api/adjustments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: selectedUserId,
          currency: adjCurrency,
          amount: adjAmount,
          reason: adjReason,
          idempotencyKey,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Adjustment failed");
      toast.success(`Balance adjustment ${json.adjustment.adjustmentRef} posted`);
      setAdjOpen(false);
      setAdjAmount("");
      setAdjReason("");
      await loadWallets();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Adjustment failed");
    } finally {
      setSubmittingAdj(false);
    }
  }

  const inrWallet = data?.wallets.find((w) => w.currency === "INR");
  const usdWallet = data?.wallets.find((w) => w.currency === "USD");
  const viewingOwn = selectedUserId === user?.id;
  const allowDeposit = viewingOwn ? canDepositOwn || canDepositAny : canDepositAny;

  return (
    <TerminalShell
      title="Independent Wallets & Cash Ledger"
      subtitle="Strict currency isolation: Indian (INR) and US (USD) wallets are never auto-converted or merged"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {canViewAll && users.length > 0 && (
            <Select
              value={selectedUserId}
              onChange={(e) => setSelectedUserId(e.target.value)}
              className="w-56"
            >
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.fullName} (@{u.username})
                </option>
              ))}
            </Select>
          )}
          {canAdjust && (
            <Button type="button" variant="outline" size="sm" onClick={() => setAdjOpen(true)}>
              <SlidersHorizontal className="h-3.5 w-3.5" /> Balance Adjustment
            </Button>
          )}
        </div>
      }
    >
      {loading ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Skeleton className="h-44" />
            <Skeleton className="h-44" />
          </div>
          <Skeleton className="h-80" />
        </div>
      ) : (
        <div className="space-y-5">
          {/* Separate INR & USD Wallets */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {[
              { wallet: inrWallet, currency: "INR" as const, title: "Indian Wallet (INR)", sub: "NSE & BSE Settlement Cash", Icon: IndianRupee },
              { wallet: usdWallet, currency: "USD" as const, title: "US Wallet (USD)", sub: "NYSE & NASDAQ Settlement Cash", Icon: DollarSign },
            ].map(({ wallet, currency, title, sub, Icon }) => (
              <Card
                key={currency}
                className={currency === "INR" ? "border-amber-500/30" : "border-sky-500/30"}
              >
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <div>
                    <CardTitle className="flex items-center gap-2">
                      <Icon className={`h-4 w-4 ${currency === "INR" ? "text-amber-500" : "text-sky-500"}`} />
                      {title}
                    </CardTitle>
                    <CardDescription>{sub}</CardDescription>
                  </div>
                  <CurrencyBadge currency={currency} />
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="font-mono text-2xl font-bold tabular-nums">
                    {formatMoneyUi(wallet?.cashBalance ?? "0", currency)}
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <span className="text-muted-foreground">Total Deposited:</span>
                      <div className="font-mono font-medium">
                        {formatMoneyUi(wallet?.totalDeposited ?? "0", currency)}
                      </div>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Total Withdrawn:</span>
                      <div className="font-mono font-medium">
                        {formatMoneyUi(wallet?.totalWithdrawn ?? "0", currency)}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {allowDeposit && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => setDepositCurrency(currency)}
                      >
                        <ArrowDownCircle className="h-3.5 w-3.5" /> Add {currency} Funds
                      </Button>
                    )}
                    {viewingOwn && canRequestWithdrawal && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setWdrCurrency(currency)}
                      >
                        <ArrowUpCircle className="h-3.5 w-3.5" /> Request {currency} Withdrawal
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          {/* Cash Ledger Table */}
          <Card>
            <CardHeader>
              <CardTitle>Reconciled Cash Ledger (INR &amp; USD Separated)</CardTitle>
              <CardDescription>
                Every deposit, approved withdrawal, trade debit/credit, reversal, and balance adjustment
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {!data || data.ledger.length === 0 ? (
                <div className="p-8 text-center text-xs text-muted-foreground">
                  No cash ledger entries recorded yet.
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Entry Ref</TableHead>
                      <TableHead>Timestamp</TableHead>
                      <TableHead>Currency</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Description</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                      <TableHead className="text-right">Balance After</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.ledger.map((l) => (
                      <TableRow key={l.id}>
                        <TableCell className="font-mono text-[11px]">{l.entryRef}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {formatDateTimeUi(l.createdAt)}
                        </TableCell>
                        <TableCell>
                          <CurrencyBadge currency={l.currency} />
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className="text-[10px]">
                            {l.entryType}
                          </Badge>
                        </TableCell>
                        <TableCell className="max-w-md truncate text-xs">{l.description}</TableCell>
                        <TableCell className="text-right">
                          <PnlText value={l.amount} currency={l.currency} />
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums font-medium">
                          {formatMoneyUi(l.balanceAfter, l.currency)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Deposit Dialog */}
      <Dialog open={Boolean(depositCurrency)} onOpenChange={(o) => !o && setDepositCurrency(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add {depositCurrency} Deposit</DialogTitle>
            <DialogDescription>
              Funds are credited immediately to the {depositCurrency} wallet and recorded in the cash ledger.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleDeposit} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="dep-amount">Amount ({depositCurrency})</Label>
              <Input
                id="dep-amount"
                type="number"
                step="any"
                min="0.01"
                value={depAmount}
                onChange={(e) => setDepAmount(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="dep-date">Deposit Date</Label>
              <Input
                id="dep-date"
                type="datetime-local"
                value={depDate}
                onChange={(e) => setDepDate(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="dep-ref">Bank / Wire Reference Number (Optional)</Label>
              <Input
                id="dep-ref"
                placeholder="e.g. NEFT-8839201 or WIRE-4412"
                value={depRef}
                onChange={(e) => setDepRef(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="dep-notes">Notes / Description</Label>
              <Input
                id="dep-notes"
                placeholder="Optional deposit notes"
                value={depNotes}
                onChange={(e) => setDepNotes(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDepositCurrency(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submittingDep}>
                {submittingDep ? "Crediting..." : `Credit ${depositCurrency} Wallet`}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Withdrawal Request Dialog */}
      <Dialog open={Boolean(wdrCurrency)} onOpenChange={(o) => !o && setWdrCurrency(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Request {wdrCurrency} Withdrawal</DialogTitle>
            <DialogDescription>
              Withdrawal requests require Super Admin approval before cash is deducted from your{" "}
              {wdrCurrency} wallet.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleWithdrawalRequest} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="wdr-amount">Amount ({wdrCurrency})</Label>
              <Input
                id="wdr-amount"
                type="number"
                step="any"
                min="0.01"
                value={wdrAmount}
                onChange={(e) => setWdrAmount(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wdr-reason">Withdrawal Reason</Label>
              <Textarea
                id="wdr-reason"
                minLength={3}
                placeholder="Bank payout details or liquidity reason..."
                value={wdrReason}
                onChange={(e) => setWdrReason(e.target.value)}
                required
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setWdrCurrency(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submittingWdr}>
                {submittingWdr ? "Submitting..." : "Submit Request"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Super Admin Balance Adjustment Dialog */}
      <Dialog open={adjOpen} onOpenChange={setAdjOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Auditable Balance Adjustment</DialogTitle>
            <DialogDescription>
              Super Admin correction entry. Enter a positive or negative signed amount with mandatory reason.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAdjustment} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Wallet Currency</Label>
                <Select
                  value={adjCurrency}
                  onChange={(e) => setAdjCurrency(e.target.value as "INR" | "USD")}
                >
                  <option value="INR">Indian Wallet (INR)</option>
                  <option value="USD">US Wallet (USD)</option>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="adj-amount">Signed Amount (+ / -)</Label>
                <Input
                  id="adj-amount"
                  type="number"
                  step="any"
                  placeholder="e.g. 500 or -250"
                  value={adjAmount}
                  onChange={(e) => setAdjAmount(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="adj-reason">Adjustment Audit Reason</Label>
              <Textarea
                id="adj-reason"
                minLength={5}
                placeholder="Detailed reconciliation reason..."
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                required
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAdjOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submittingAdj}>
                {submittingAdj ? "Posting..." : "Post Adjustment"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </TerminalShell>
  );
}

export default function WalletsPage() {
  return (
    <Suspense fallback={<div className="p-6 text-xs text-muted-foreground">Loading wallets...</div>}>
      <WalletsPageContent />
    </Suspense>
  );
}
