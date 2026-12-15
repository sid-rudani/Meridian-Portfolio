"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, ArrowUpRight, DollarSign, IndianRupee, Settings2, Users } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/components/auth-context";
import { TerminalShell } from "@/components/terminal-shell";
import { RefreshPricesButton } from "@/components/refresh-prices-button";
import { CurrencyBadge, PnlText } from "@/components/pnl-display";
import { MarketValuationChart } from "@/components/dashboard-charts";
import { ConsolidatedData, MarketSummaryData } from "@/components/portfolio-view";
import { HoldingRow } from "@/components/holdings-table";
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
import { Input, Label } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/primitives";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDateTimeUi, formatMoneyUi } from "@/lib/format-ui";

interface GlobalDashboardData {
  totalUsers: number;
  activeUsers: number;
  pendingWithdrawalsCount: number;
  indianSummary: MarketSummaryData;
  usSummary: MarketSummaryData;
  consolidated: ConsolidatedData;
  userPortfolios: Array<{
    userId: string;
    username: string;
    fullName: string;
    isActive: boolean;
    roles: string[];
    indian: MarketSummaryData;
    us: MarketSummaryData;
    consolidatedTotalInr: string;
    consolidatedPnlInr: string;
  }>;
  topHoldings: HoldingRow[];
  recentTransactions: Array<{
    id: string;
    transactionRef: string;
    userId: string;
    ownerName: string;
    ownerUsername: string;
    type: "BUY" | "SELL";
    status: "POSTED" | "REVERSED";
    market: "INDIA" | "US";
    currency: "INR" | "USD";
    exchange: string;
    symbol: string;
    stockName: string;
    quantity: string;
    pricePerShare: string;
    netAmount: string;
    realizedPnl: string | null;
    transactionDate: string;
  }>;
  lastValuationRefreshAt: string | null;
}

export default function GlobalDashboardPage() {
  const { hasPermission } = useAuth();
  const [data, setData] = useState<GlobalDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [fxModalOpen, setFxModalOpen] = useState(false);
  const [fxRateInput, setFxRateInput] = useState("");
  const [fxNotesInput, setFxNotesInput] = useState("");
  const [savingFx, setSavingFx] = useState(false);

  const loadDashboard = useCallback(async () => {
    try {
      const res = await fetch("/api/dashboard/global", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error?.message ?? "Unable to load global dashboard");
      }
      setData(json);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load dashboard");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  async function handleSaveFxRate(e: React.FormEvent) {
    e.preventDefault();
    setSavingFx(true);
    try {
      const res = await fetch("/api/fx", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rate: fxRateInput, notes: fxNotesInput }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Failed to update FX rate");
      toast.success(`Reporting USD/INR FX rate updated to ₹${fxRateInput}`);
      setFxModalOpen(false);
      await loadDashboard();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "FX update failed");
    } finally {
      setSavingFx(false);
    }
  }

  return (
    <TerminalShell
      title="Global Pool Terminal"
      subtitle="Multi-user investment pool valuation, realized & unrealized P&L across India (INR) and US (USD)"
      actions={
        <div className="flex items-center gap-2">
          {hasPermission("fx:manage") && data && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setFxRateInput(data.consolidated.fx.rate);
                setFxNotesInput("");
                setFxModalOpen(true);
              }}
            >
              <Settings2 className="h-3.5 w-3.5" />
              <span>FX: ₹{data.consolidated.fx.rate}</span>
            </Button>
          )}
          {hasPermission("market:refresh") && (
            <RefreshPricesButton
              lastRefreshedAt={data?.lastValuationRefreshAt}
              onRefreshed={loadDashboard}
            />
          )}
        </div>
      }
    >
      {loading ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Skeleton className="h-40" />
            <Skeleton className="h-40" />
            <Skeleton className="h-40" />
          </div>
          <Skeleton className="h-72" />
        </div>
      ) : error ? (
        <Card className="border-destructive/40">
          <CardContent className="flex items-center gap-3 p-6 text-xs text-destructive">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </CardContent>
        </Card>
      ) : (
        data && (
          <div className="space-y-5">
            {/* Top KPI Strip */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              {/* Indian Pool */}
              <Card className="border-amber-500/30">
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <div>
                    <CardTitle className="flex items-center gap-1.5">
                      <IndianRupee className="h-4 w-4 text-amber-500" />
                      Indian Pool (INR)
                    </CardTitle>
                    <CardDescription>NSE / BSE • Independent INR Ledgers</CardDescription>
                  </div>
                  <CurrencyBadge currency="INR" />
                </CardHeader>
                <CardContent className="space-y-2.5">
                  <div className="font-mono text-xl font-bold tabular-nums">
                    {formatMoneyUi(data.indianSummary.totalPortfolioValue, "INR")}
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <span className="text-muted-foreground">Wallet Cash:</span>
                      <div className="font-mono font-semibold tabular-nums">
                        {formatMoneyUi(data.indianSummary.availableCash, "INR")}
                      </div>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Holdings Value:</span>
                      <div className="font-mono font-semibold tabular-nums">
                        {formatMoneyUi(data.indianSummary.currentHoldingsValue, "INR")}
                      </div>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Realized P&amp;L:</span>
                      <div>
                        <PnlText value={data.indianSummary.realizedPnl} currency="INR" />
                      </div>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Unrealized P&amp;L:</span>
                      <div>
                        <PnlText value={data.indianSummary.unrealizedPnl} currency="INR" />
                      </div>
                    </div>
                  </div>
                  <div className="border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
                    Total INR Deposits: {formatMoneyUi(data.indianSummary.totalDeposits, "INR")}
                  </div>
                </CardContent>
              </Card>

              {/* US Pool */}
              <Card className="border-sky-500/30">
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <div>
                    <CardTitle className="flex items-center gap-1.5">
                      <DollarSign className="h-4 w-4 text-sky-500" />
                      US Pool (USD)
                    </CardTitle>
                    <CardDescription>NYSE / NASDAQ • Independent USD Ledgers</CardDescription>
                  </div>
                  <CurrencyBadge currency="USD" />
                </CardHeader>
                <CardContent className="space-y-2.5">
                  <div className="font-mono text-xl font-bold tabular-nums">
                    {formatMoneyUi(data.usSummary.totalPortfolioValue, "USD")}
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <span className="text-muted-foreground">Wallet Cash:</span>
                      <div className="font-mono font-semibold tabular-nums">
                        {formatMoneyUi(data.usSummary.availableCash, "USD")}
                      </div>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Holdings Value:</span>
                      <div className="font-mono font-semibold tabular-nums">
                        {formatMoneyUi(data.usSummary.currentHoldingsValue, "USD")}
                      </div>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Realized P&amp;L:</span>
                      <div>
                        <PnlText value={data.usSummary.realizedPnl} currency="USD" />
                      </div>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Unrealized P&amp;L:</span>
                      <div>
                        <PnlText value={data.usSummary.unrealizedPnl} currency="USD" />
                      </div>
                    </div>
                  </div>
                  <div className="border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
                    Total USD Deposits: {formatMoneyUi(data.usSummary.totalDeposits, "USD")}
                  </div>
                </CardContent>
              </Card>

              {/* Consolidated Reporting */}
              <Card className="border-primary/35">
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <div>
                    <CardTitle>Consolidated Reporting (INR Eq.)</CardTitle>
                    <CardDescription>
                      1 USD = ₹{data.consolidated.fx.rate} ({data.consolidated.fx.source})
                    </CardDescription>
                  </div>
                  <Badge variant="outline" className="text-[10px]">
                    Reporting Only
                  </Badge>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  <div className="font-mono text-xl font-bold tabular-nums">
                    {formatMoneyUi(data.consolidated.totalPoolValueInrEquivalent, "INR")}
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <span className="text-muted-foreground">Consolidated P&amp;L:</span>
                      <div>
                        <PnlText
                          value={data.consolidated.totalPnlInrEquivalent}
                          currency="INR"
                          className="font-semibold"
                        />
                      </div>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Pool Participants:</span>
                      <div className="flex items-center gap-1.5 font-mono font-semibold">
                        <Users className="h-3.5 w-3.5 text-primary" />
                        {data.activeUsers} / {data.totalUsers} active
                      </div>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Consolidated Realized:</span>
                      <div>
                        <PnlText
                          value={data.consolidated.totalRealizedPnlInrEquivalent}
                          currency="INR"
                        />
                      </div>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Consolidated Unrealized:</span>
                      <div>
                        <PnlText
                          value={data.consolidated.totalUnrealizedPnlInrEquivalent}
                          currency="INR"
                        />
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
                    <span>FX As Of: {formatDateTimeUi(data.consolidated.fx.effectiveAt)}</span>
                    {data.pendingWithdrawalsCount > 0 && (
                      <Link
                        href="/withdrawals"
                        className="font-semibold text-amber-500 hover:underline"
                      >
                        {data.pendingWithdrawalsCount} pending withdrawal(s)
                      </Link>
                    )}
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Chart + Top Holdings */}
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-5">
              <div className="xl:col-span-3">
                <MarketValuationChart
                  data={data.userPortfolios.map((u) => ({
                    name: u.username,
                    inrValue: Number(u.indian.totalPortfolioValue),
                    usdInInrValue:
                      Number(u.us.totalPortfolioValue) * Number(data.consolidated.fx.rate),
                    pnlInr: Number(u.consolidatedPnlInr),
                  }))}
                />
              </div>

              <Card className="xl:col-span-2">
                <CardHeader>
                  <CardTitle>Top Performing Holdings</CardTitle>
                  <CardDescription>Ranked by unrealized return % across all members</CardDescription>
                </CardHeader>
                <CardContent>
                  {data.topHoldings.length === 0 ? (
                    <p className="py-8 text-center text-xs text-muted-foreground">
                      No active equity holdings yet.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {data.topHoldings.slice(0, 6).map((h) => (
                        <div
                          key={h.holdingId}
                          className="flex items-center justify-between rounded-md border border-border/70 px-3 py-2"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-xs font-semibold">{h.symbol}</span>
                              <Badge variant="outline" className="text-[10px]">
                                {h.exchange}
                              </Badge>
                            </div>
                            <div className="truncate text-[11px] text-muted-foreground">
                              {h.ownerName} • {Number(h.quantity)} sh @{" "}
                              {formatMoneyUi(h.currentLtp, h.currency)}
                            </div>
                          </div>
                          <div className="text-right">
                            <PnlText
                              value={h.unrealizedPnl}
                              currency={h.currency}
                              percent={h.unrealizedPnlPercent}
                              className="text-xs"
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

            {/* User-Wise Portfolio Overview */}
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle>User-Wise Portfolio Overview</CardTitle>
                  <CardDescription>
                    Independent INR and USD balances alongside consolidated INR reporting figures
                  </CardDescription>
                </div>
                <Button asChild variant="outline" size="sm">
                  <Link href="/holdings">View All Holdings</Link>
                </Button>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Participant</TableHead>
                      <TableHead className="text-right">INR Cash</TableHead>
                      <TableHead className="text-right">INR Holdings</TableHead>
                      <TableHead className="text-right">INR P&amp;L</TableHead>
                      <TableHead className="text-right">USD Cash</TableHead>
                      <TableHead className="text-right">USD Holdings</TableHead>
                      <TableHead className="text-right">USD P&amp;L</TableHead>
                      <TableHead className="text-right">Consolidated (INR Eq.)</TableHead>
                      <TableHead className="text-right">Inspect</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.userPortfolios.map((u) => (
                      <TableRow key={u.userId}>
                        <TableCell>
                          <div className="flex items-center gap-1.5">
                            <span className="font-medium">{u.fullName}</span>
                            {!u.isActive && <Badge variant="destructive">Inactive</Badge>}
                          </div>
                          <div className="font-mono text-[10px] text-muted-foreground">
                            @{u.username}
                          </div>
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          {formatMoneyUi(u.indian.availableCash, "INR")}
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          {formatMoneyUi(u.indian.currentHoldingsValue, "INR")}
                        </TableCell>
                        <TableCell className="text-right">
                          <PnlText value={u.indian.totalPnl} currency="INR" />
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          {formatMoneyUi(u.us.availableCash, "USD")}
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          {formatMoneyUi(u.us.currentHoldingsValue, "USD")}
                        </TableCell>
                        <TableCell className="text-right">
                          <PnlText value={u.us.totalPnl} currency="USD" />
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums font-semibold">
                          {formatMoneyUi(u.consolidatedTotalInr, "INR")}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button asChild variant="ghost" size="sm">
                            <Link href={`/users/${u.userId}`}>
                              Open <ArrowUpRight className="h-3.5 w-3.5" />
                            </Link>
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            {/* Recent Transactions */}
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle>Recent Pool Transactions</CardTitle>
                  <CardDescription>Latest manual buy &amp; sell ledger entries</CardDescription>
                </div>
                <Button asChild variant="outline" size="sm">
                  <Link href="/transactions">Full Ledger</Link>
                </Button>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Ref</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead>Owner</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Stock</TableHead>
                      <TableHead className="text-right">Qty</TableHead>
                      <TableHead className="text-right">Price</TableHead>
                      <TableHead className="text-right">Net Amount</TableHead>
                      <TableHead className="text-right">Realized P&amp;L</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.recentTransactions.map((t) => (
                      <TableRow key={t.id}>
                        <TableCell className="font-mono text-[11px]">{t.transactionRef}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {formatDateTimeUi(t.transactionDate)}
                        </TableCell>
                        <TableCell className="text-xs">{t.ownerName}</TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1">
                            <Badge variant={t.type === "BUY" ? "default" : "secondary"}>
                              {t.type}
                            </Badge>
                            {t.status === "REVERSED" && (
                              <Badge variant="destructive">REVERSED</Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          <span className="font-mono font-semibold">{t.symbol}</span>{" "}
                          <span className="text-[10px] text-muted-foreground">({t.exchange})</span>
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          {Number(t.quantity)}
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          {formatMoneyUi(t.pricePerShare, t.currency)}
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          {formatMoneyUi(t.netAmount, t.currency)}
                        </TableCell>
                        <TableCell className="text-right">
                          {t.realizedPnl ? (
                            <PnlText value={t.realizedPnl} currency={t.currency} />
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </div>
        )
      )}

      {/* FX Rate Modal */}
      <Dialog open={fxModalOpen} onOpenChange={setFxModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Update Consolidated Reporting FX Rate (USD → INR)</DialogTitle>
            <DialogDescription>
              This rate applies strictly to consolidated INR reporting. It never alters USD/INR wallet balances or historical records.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveFxRate} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="fx-rate">1 USD = ? INR</Label>
              <Input
                id="fx-rate"
                type="number"
                step="0.0001"
                min="1"
                value={fxRateInput}
                onChange={(e) => setFxRateInput(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="fx-notes">Audit Notes</Label>
              <Input
                id="fx-notes"
                placeholder="Reason or FX reference source"
                value={fxNotesInput}
                onChange={(e) => setFxNotesInput(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFxModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={savingFx}>
                {savingFx ? "Saving..." : "Save FX Rate"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </TerminalShell>
  );
}
