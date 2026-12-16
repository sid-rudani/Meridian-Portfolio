"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import Decimal from "decimal.js";
import { Eye, History, Plus, RefreshCw, RotateCcw, Search, Upload } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/components/auth-context";
import { TerminalShell } from "@/components/terminal-shell";
import { CurrencyBadge, PnlText } from "@/components/pnl-display";
import { BulkHistoricalUpload } from "@/components/bulk-historical-upload";
import { StockTransactionsDialog } from "@/components/stock-transactions-dialog";
import type { HoldingRow } from "@/components/holdings-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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

interface TxnRecord {
  id: string;
  transactionRef: string;
  userId: string;
  type: "BUY" | "SELL";
  status: "POSTED" | "REVERSED";
  market: "INDIA" | "US";
  currency: "INR" | "USD";
  quantity: string;
  pricePerShare: string;
  grossAmount: string;
  charges: string;
  netAmount: string;
  costBasisUsed: string | null;
  realizedPnl: string | null;
  avgCostAfter: string | null;
  targetPrice: string | null;
  stopLossPrice: string | null;
  transactionDate: string;
  notes: string | null;
  user: { id: string; username: string; fullName: string };
  createdBy: { id: string; username: string; fullName: string };
  stock: {
    id: string;
    symbol: string;
    yahooSymbol: string;
    name: string;
    exchange: { code: string };
  };
  correctionsAsOriginal: Array<{
    id: string;
    correctionRef: string;
    correctionType: string;
    reason: string;
    createdAt: string;
    createdBy: { username: string; fullName: string };
    replacementTransaction: { id: string; transactionRef: string } | null;
  }>;
}

interface UserOption {
  id: string;
  username: string;
  fullName: string;
  isActive: boolean;
}

function TransactionsPageContent() {
  const searchParams = useSearchParams();
  const initialUserId = searchParams.get("userId") ?? "";

  const { user, hasPermission } = useAuth();
  const canTradeAny = hasPermission("transactions:create_any");
  const canTradeOwn = hasPermission("transactions:create_own");
  const canTrade = canTradeAny || canTradeOwn;
  const canCorrect = hasPermission("transactions:correct");
  const canViewUsers = hasPermission("users:view_all");

  const [transactions, setTransactions] = useState<TxnRecord[]>([]);
  const [users, setUsers] = useState<UserOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"LEDGER" | "BULK_HISTORICAL">("LEDGER");
  const [search, setSearch] = useState("");
  const [marketFilter, setMarketFilter] = useState("ALL");
  const [typeFilter, setTypeFilter] = useState("ALL");

  // Sell holdings dropdown state
  const [sellHoldings, setSellHoldings] = useState<HoldingRow[]>([]);
  const [loadingSellHoldings, setLoadingSellHoldings] = useState(false);
  const [selectedSellHoldingId, setSelectedSellHoldingId] = useState("");

  // Stock trade history modal
  const [historyStock, setHistoryStock] = useState<{
    stockId: string;
    symbol: string;
    exchange: string;
    stockName: string;
    currency: "INR" | "USD";
    userId?: string;
    ownerName?: string;
  } | null>(null);

  // Trade modal state
  const [tradeModalOpen, setTradeModalOpen] = useState(false);
  const [tradeType, setTradeType] = useState<"BUY" | "SELL">("BUY");
  const [ownerId, setOwnerId] = useState(initialUserId);
  const [market, setMarket] = useState<"INDIA" | "US">("INDIA");
  const [exchangeCode, setExchangeCode] = useState<"NSE" | "BSE" | "NYSE" | "NASDAQ">("NSE");
  const [symbol, setSymbol] = useState("");
  const [stockName, setStockName] = useState("");
  const [quantity, setQuantity] = useState("");
  const [pricePerShare, setPricePerShare] = useState("");
  const [charges, setCharges] = useState("0");
  const [transactionDate, setTransactionDate] = useState(() =>
    new Date().toISOString().slice(0, 16)
  );
  const [targetPrice, setTargetPrice] = useState("");
  const [stopLossPrice, setStopLossPrice] = useState("");
  const [notes, setNotes] = useState("");
  const [fetchingQuote, setFetchingQuote] = useState(false);
  const [submittingTrade, setSubmittingTrade] = useState(false);

  // Detail & Correction modals
  const [selectedTxn, setSelectedTxn] = useState<TxnRecord | null>(null);
  const [correctTxn, setCorrectTxn] = useState<TxnRecord | null>(null);
  const [correctionReason, setCorrectionReason] = useState("");
  const [submittingCorrection, setSubmittingCorrection] = useState(false);

  const loadData = useCallback(async () => {
    if (!user) return;
    try {
      const qs = new URLSearchParams();
      if (initialUserId && canViewUsers) qs.set("userId", initialUserId);
      if (marketFilter !== "ALL") qs.set("market", marketFilter);
      if (typeFilter !== "ALL") qs.set("type", typeFilter);
      if (search.trim()) qs.set("search", search.trim());

      const reqs: Promise<Response>[] = [
        fetch(`/api/transactions?${qs.toString()}`, { cache: "no-store" }),
      ];
      if (canViewUsers) {
        reqs.push(fetch("/api/users", { cache: "no-store" }));
      }

      const [txRes, usersRes] = await Promise.all(reqs);
      const txJson = await txRes.json();
      if (!txRes.ok) throw new Error(txJson?.error?.message ?? "Failed to load transactions");
      setTransactions(txJson.transactions ?? []);

      if (usersRes && usersRes.ok) {
        const usersJson = await usersRes.json();
        setUsers(usersJson.users ?? []);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load transactions");
    } finally {
      setLoading(false);
    }
  }, [user, initialUserId, canViewUsers, marketFilter, typeFilter, search]);

  useEffect(() => {
    if (user) {
      if (!ownerId) setOwnerId(initialUserId || user.id);
      loadData();
    }
  }, [user, ownerId, initialUserId, loadData]);

  const effectiveOwnerId = canTradeAny ? ownerId || user?.id || "" : user?.id || "";

  const loadSellHoldings = useCallback(async (targetUserId: string) => {
    if (!targetUserId) return;
    setLoadingSellHoldings(true);
    try {
      const res = await fetch(`/api/portfolios/${targetUserId}`, {
        cache: "no-store",
        credentials: "include",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Failed to load owner holdings");
      const list: HoldingRow[] = json.holdings ?? [];
      setSellHoldings(list);
      if (list.length > 0) {
        const first = list[0];
        setSelectedSellHoldingId(first.holdingId);
        setMarket(first.market);
        setExchangeCode(first.exchange as "NSE" | "BSE" | "NYSE" | "NASDAQ");
        setSymbol(first.symbol);
        setStockName(first.stockName);
        setPricePerShare(first.currentLtp);
      } else {
        setSelectedSellHoldingId("");
        setSymbol("");
        setStockName("");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load holdings");
      setSellHoldings([]);
    } finally {
      setLoadingSellHoldings(false);
    }
  }, []);

  useEffect(() => {
    if (tradeModalOpen && tradeType === "SELL" && effectiveOwnerId) {
      loadSellHoldings(effectiveOwnerId);
    }
  }, [tradeModalOpen, tradeType, effectiveOwnerId, loadSellHoldings]);

  const selectedSellHolding = useMemo(
    () => sellHoldings.find((h) => h.holdingId === selectedSellHoldingId) ?? null,
    [sellHoldings, selectedSellHoldingId]
  );

  function handleSelectSellHolding(holdingId: string) {
    setSelectedSellHoldingId(holdingId);
    const found = sellHoldings.find((h) => h.holdingId === holdingId);
    if (found) {
      setMarket(found.market);
      setExchangeCode(found.exchange as "NSE" | "BSE" | "NYSE" | "NASDAQ");
      setSymbol(found.symbol);
      setStockName(found.stockName);
      setPricePerShare(found.currentLtp);
    }
  }

  // Pre-fill Buy ticket when navigated from Global Watchlist
  useEffect(() => {
    const buySymbol = searchParams.get("buySymbol");
    if (buySymbol && canTrade) {
      const m = searchParams.get("market") === "US" ? "US" : "INDIA";
      const ex = (searchParams.get("exchange") || (m === "US" ? "NASDAQ" : "NSE")) as
        | "NSE"
        | "BSE"
        | "NYSE"
        | "NASDAQ";
      setTradeType("BUY");
      setMarket(m);
      setExchangeCode(ex);
      setSymbol(buySymbol.toUpperCase());
      setStockName(searchParams.get("stockName") ?? "");
      setTargetPrice(searchParams.get("target") ?? "");
      setStopLossPrice(searchParams.get("sl") ?? "");
      setNotes(searchParams.get("notes") ?? "");
      if (searchParams.get("price")) setPricePerShare(searchParams.get("price") ?? "");
      setTradeModalOpen(true);
    }
  }, [searchParams, canTrade]);

  async function handleFetchYahooQuote() {
    if (!symbol.trim()) return;
    setFetchingQuote(true);
    try {
      const res = await fetch(
        `/api/market-data/quote?symbol=${encodeURIComponent(
          symbol.trim()
        )}&exchange=${exchangeCode}`,
        { credentials: "include" }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Yahoo quote unavailable");
      setPricePerShare(json.quote.price);
      if (json.quote.name && !stockName) {
        setStockName(json.quote.name);
      }
      toast.success(`Fetched live Yahoo LTP: ${json.quote.price}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to fetch Yahoo quote");
    } finally {
      setFetchingQuote(false);
    }
  }

  // Keep exchange synced with market
  function handleMarketChange(nextMarket: "INDIA" | "US") {
    setMarket(nextMarket);
    setExchangeCode(nextMarket === "INDIA" ? "NSE" : "NASDAQ");
  }

  const tradePreview = useMemo(() => {
    try {
      const q = new Decimal(quantity || 0);
      const p = new Decimal(pricePerShare || 0);
      const c = new Decimal(charges || 0);
      const gross = q.times(p);
      const net = tradeType === "BUY" ? gross.plus(c) : gross.minus(c);
      return {
        gross: gross.toFixed(2),
        net: net.toFixed(2),
      };
    } catch {
      return { gross: "0.00", net: "0.00" };
    }
  }, [quantity, pricePerShare, charges, tradeType]);

  async function handleSubmitTrade(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    setSubmittingTrade(true);
    try {
      const idempotencyKey =
        typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : undefined;
      const res = await fetch("/api/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: canTradeAny ? ownerId || user.id : user.id,
          type: tradeType,
          market,
          exchangeCode,
          symbol: symbol.trim().toUpperCase(),
          stockName: stockName.trim() || undefined,
          quantity,
          pricePerShare,
          charges: charges || "0",
          transactionDate: new Date(transactionDate).toISOString(),
          targetPrice: tradeType === "BUY" ? targetPrice : undefined,
          stopLossPrice: tradeType === "BUY" ? stopLossPrice : undefined,
          notes: notes.trim() || undefined,
          idempotencyKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message ?? "Failed to record transaction");

      toast.success(
        `${tradeType} recorded (${data.transaction.transactionRef}) for ${data.transaction.stock.symbol}`
      );
      setTradeModalOpen(false);
      setSymbol("");
      setStockName("");
      setQuantity("");
      setPricePerShare("");
      setCharges("0");
      setTargetPrice("");
      setStopLossPrice("");
      setNotes("");
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Transaction failed");
    } finally {
      setSubmittingTrade(false);
    }
  }

  async function handleSubmitReversal(e: React.FormEvent) {
    e.preventDefault();
    if (!correctTxn) return;
    setSubmittingCorrection(true);
    try {
      const res = await fetch(`/api/transactions/${correctTxn.id}/correct`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: correctionReason }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message ?? "Failed to reverse transaction");
      toast.success(
        `Transaction reversed (${data.correction.correctionRef}). Wallet & holdings recalculated.`
      );
      setCorrectTxn(null);
      setCorrectionReason("");
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Reversal failed");
    } finally {
      setSubmittingCorrection(false);
    }
  }

  return (
    <TerminalShell
      title="Stock Transactions"
      subtitle="Manual buy/sell recording, weighted-average cost tracking, and auditable reversals"
      actions={
        canTrade ? (
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              onClick={() => {
                setTradeType("BUY");
                setTradeModalOpen(true);
              }}
            >
              <Plus className="h-3.5 w-3.5" /> Record Buy
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setTradeType("SELL");
                setQuantity("");
                setPricePerShare("");
                setCharges("0");
                setNotes("");
                setTradeModalOpen(true);
              }}
            >
              <Plus className="h-3.5 w-3.5" /> Record Sell
            </Button>
            <Button
              size="sm"
              variant={activeTab === "BULK_HISTORICAL" ? "default" : "outline"}
              onClick={() =>
                setActiveTab((prev) => (prev === "LEDGER" ? "BULK_HISTORICAL" : "LEDGER"))
              }
            >
              <Upload className="h-3.5 w-3.5" />
              {activeTab === "BULK_HISTORICAL" ? "Back to Ledger" : "Mass Upload Closed Trades"}
            </Button>
          </div>
        ) : null
      }
    >
      <div className="space-y-4">
        {activeTab === "BULK_HISTORICAL" && user && canTrade ? (
          <BulkHistoricalUpload
            currentUserId={user.id}
            currentUserLabel={`${user.fullName} (@${user.username})`}
            users={users}
            canTradeAny={canTradeAny}
            onImported={async () => {
              await loadData();
              setActiveTab("LEDGER");
            }}
          />
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              placeholder="Search ref, symbol, company, or owner..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8"
            />
          </div>
          <Select
            value={marketFilter}
            onChange={(e) => setMarketFilter(e.target.value)}
            className="w-36"
          >
            <option value="ALL">All Markets</option>
            <option value="INDIA">India (INR)</option>
            <option value="US">US (USD)</option>
          </Select>
          <Select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="w-32"
          >
            <option value="ALL">All Types</option>
            <option value="BUY">BUY</option>
            <option value="SELL">SELL</option>
          </Select>
        </div>

        {loading ? (
          <Skeleton className="h-96 w-full" />
        ) : transactions.length === 0 ? (
          <Card className="border-dashed">
            <CardContent className="p-8 text-center text-xs text-muted-foreground">
              No transactions found for the active filter.
            </CardContent>
          </Card>
        ) : (
          <Card>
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
                    <TableHead className="text-right">Charges</TableHead>
                    <TableHead className="text-right">Net Total</TableHead>
                    <TableHead className="text-right">Realized P&amp;L</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {transactions.map((t) => (
                    <TableRow
                      key={t.id}
                      className={t.status === "REVERSED" ? "opacity-60" : undefined}
                    >
                      <TableCell className="font-mono text-[11px]">{t.transactionRef}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatDateTimeUi(t.transactionDate)}
                      </TableCell>
                      <TableCell>
                        <div className="text-xs font-medium">{t.user.fullName}</div>
                        <div className="font-mono text-[10px] text-muted-foreground">
                          @{t.user.username}
                        </div>
                      </TableCell>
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
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setHistoryStock({
                                stockId: t.stock.id,
                                symbol: t.stock.symbol,
                                exchange: t.stock.exchange.code,
                                stockName: t.stock.name,
                                currency: t.currency,
                                userId: t.userId,
                                ownerName: t.user.fullName,
                              })
                            }
                            className="font-mono font-semibold text-primary hover:underline"
                            title="View all Buy & Sell transactions for this stock"
                          >
                            {t.stock.symbol}
                          </button>
                          <CurrencyBadge currency={t.currency} />
                        </div>
                        <div className="text-[10px] text-muted-foreground">
                          {t.stock.exchange.code}
                        </div>
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums">
                        {Number(t.quantity)}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums">
                        {formatMoneyUi(t.pricePerShare, t.currency)}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums text-muted-foreground">
                        {formatMoneyUi(t.charges, t.currency)}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums font-medium">
                        {formatMoneyUi(t.netAmount, t.currency)}
                      </TableCell>
                      <TableCell className="text-right">
                        {t.realizedPnl ? (
                          <PnlText value={t.realizedPnl} currency={t.currency} />
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            title="Inspect Details"
                            onClick={() => setSelectedTxn(t)}
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </Button>
                          {canCorrect && t.status === "POSTED" && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              title="Reverse / Correct Transaction"
                              onClick={() => {
                                setCorrectTxn(t);
                                setCorrectionReason("");
                              }}
                            >
                              <RotateCcw className="h-3.5 w-3.5 text-amber-500" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}
          </>
        )}
      </div>

      {/* Record Manual Trade Dialog */}
      <Dialog open={tradeModalOpen} onOpenChange={setTradeModalOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Record Manual {tradeType} Transaction</DialogTitle>
            <DialogDescription>
              Manual ledger entry only — no broker order is executed. Uses independent{" "}
              {market === "INDIA" ? "INR" : "USD"} wallet.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmitTrade} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Transaction Type</Label>
                <Select
                  value={tradeType}
                  onChange={(e) => setTradeType(e.target.value as "BUY" | "SELL")}
                >
                  <option value="BUY">BUY</option>
                  <option value="SELL">SELL</option>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Portfolio Owner</Label>
                {canTradeAny ? (
                  <Select value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.fullName} (@{u.username})
                      </option>
                    ))}
                  </Select>
                ) : (
                  <Input value={user ? `${user.fullName} (@${user.username})` : ""} disabled />
                )}
              </div>
            </div>

            {tradeType === "SELL" ? (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="sell-holding-select">Select Stock from Holdings *</Label>
                    {selectedSellHolding && (
                      <button
                        type="button"
                        onClick={() =>
                          setHistoryStock({
                            stockId: selectedSellHolding.stockId,
                            symbol: selectedSellHolding.symbol,
                            exchange: selectedSellHolding.exchange,
                            stockName: selectedSellHolding.stockName,
                            currency: selectedSellHolding.currency,
                            userId: selectedSellHolding.userId,
                            ownerName: selectedSellHolding.ownerName,
                          })
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                      >
                        <History className="h-3 w-3" /> View Stock Trades
                      </button>
                    )}
                  </div>
                  {loadingSellHoldings ? (
                    <div className="rounded-md border border-border p-2.5 text-xs text-muted-foreground">
                      Loading held positions...
                    </div>
                  ) : sellHoldings.length === 0 ? (
                    <div className="rounded-md border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive">
                      This portfolio currently has no open holdings to sell.
                    </div>
                  ) : (
                    <Select
                      id="sell-holding-select"
                      value={selectedSellHoldingId}
                      onChange={(e) => handleSelectSellHolding(e.target.value)}
                      required
                    >
                      {sellHoldings.map((h) => (
                        <option key={h.holdingId} value={h.holdingId}>
                          {h.symbol} ({h.exchange}) — Held: {Number(h.quantity)} | Avg:{" "}
                          {formatMoneyUi(h.averageCostPrice, h.currency)} | LTP:{" "}
                          {formatMoneyUi(h.currentLtp, h.currency)}
                        </option>
                      ))}
                    </Select>
                  )}
                </div>

                {selectedSellHolding && (
                  <div className="grid grid-cols-3 gap-2 rounded-md border border-border bg-muted/30 p-2.5 text-[11px]">
                    <div>
                      <span className="text-muted-foreground">Held Qty:</span>{" "}
                      <strong className="font-mono">{Number(selectedSellHolding.quantity)}</strong>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Avg Cost:</span>{" "}
                      <strong className="font-mono">
                        {formatMoneyUi(selectedSellHolding.averageCostPrice, selectedSellHolding.currency)}
                      </strong>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Live LTP:</span>{" "}
                      <strong className="font-mono">
                        {formatMoneyUi(selectedSellHolding.currentLtp, selectedSellHolding.currency)}
                      </strong>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-3 gap-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="tx-qty">Quantity *</Label>
                      {selectedSellHolding && (
                        <button
                          type="button"
                          onClick={() => setQuantity(selectedSellHolding.quantity)}
                          className="text-[11px] font-medium text-primary hover:underline"
                        >
                          Max ({Number(selectedSellHolding.quantity)})
                        </button>
                      )}
                    </div>
                    <Input
                      id="tx-qty"
                      type="number"
                      step="any"
                      min="0.000001"
                      max={selectedSellHolding?.quantity}
                      value={quantity}
                      onChange={(e) => setQuantity(e.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="tx-price">
                      Price / Share ({market === "INDIA" ? "INR" : "USD"}) *
                    </Label>
                    <div className="flex gap-1">
                      <Input
                        id="tx-price"
                        type="number"
                        step="any"
                        min="0.000001"
                        value={pricePerShare}
                        onChange={(e) => setPricePerShare(e.target.value)}
                        required
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleFetchYahooQuote}
                        disabled={fetchingQuote || !symbol.trim()}
                        title="Fetch live Yahoo LTP"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${fetchingQuote ? "animate-spin" : ""}`}
                        />
                      </Button>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="tx-charges">Brokerage &amp; Charges</Label>
                    <Input
                      id="tx-charges"
                      type="number"
                      step="any"
                      min="0"
                      value={charges}
                      onChange={(e) => setCharges(e.target.value)}
                    />
                  </div>
                </div>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>Market</Label>
                    <Select
                      value={market}
                      onChange={(e) => handleMarketChange(e.target.value as "INDIA" | "US")}
                    >
                      <option value="INDIA">India (INR Wallet)</option>
                      <option value="US">United States (USD Wallet)</option>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Exchange</Label>
                    <Select
                      value={exchangeCode}
                      onChange={(e) =>
                        setExchangeCode(e.target.value as "NSE" | "BSE" | "NYSE" | "NASDAQ")
                      }
                    >
                      {market === "INDIA" ? (
                        <>
                          <option value="NSE">NSE (.NS)</option>
                          <option value="BSE">BSE (.BO)</option>
                        </>
                      ) : (
                        <>
                          <option value="NASDAQ">NASDAQ</option>
                          <option value="NYSE">NYSE</option>
                        </>
                      )}
                    </Select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="tx-symbol">Stock Symbol *</Label>
                    <div className="flex gap-1.5">
                      <Input
                        id="tx-symbol"
                        placeholder={market === "INDIA" ? "e.g. RELIANCE, INFY" : "e.g. AAPL, MSFT"}
                        value={symbol}
                        onChange={(e) => setSymbol(e.target.value)}
                        required
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleFetchYahooQuote}
                        disabled={fetchingQuote || !symbol.trim()}
                        title="Fetch live LTP from Yahoo Finance"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${fetchingQuote ? "animate-spin" : ""}`}
                        />
                        LTP
                      </Button>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="tx-name">Company Name (auto-filled from Yahoo)</Label>
                    <Input
                      id="tx-name"
                      placeholder="Optional company full name"
                      value={stockName}
                      onChange={(e) => setStockName(e.target.value)}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="tx-qty">Quantity *</Label>
                    <Input
                      id="tx-qty"
                      type="number"
                      step="any"
                      min="0.000001"
                      value={quantity}
                      onChange={(e) => setQuantity(e.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="tx-price">
                      Price / Share ({market === "INDIA" ? "INR" : "USD"}) *
                    </Label>
                    <Input
                      id="tx-price"
                      type="number"
                      step="any"
                      min="0.000001"
                      value={pricePerShare}
                      onChange={(e) => setPricePerShare(e.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="tx-charges">Brokerage &amp; Charges</Label>
                    <Input
                      id="tx-charges"
                      type="number"
                      step="any"
                      min="0"
                      value={charges}
                      onChange={(e) => setCharges(e.target.value)}
                    />
                  </div>
                </div>
              </>
            )}

            {tradeType === "BUY" && (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="tx-target">
                    Target Price ({market === "INDIA" ? "INR" : "USD"}) *
                  </Label>
                  <Input
                    id="tx-target"
                    type="number"
                    step="any"
                    min="0.000001"
                    placeholder="Required target price"
                    value={targetPrice}
                    onChange={(e) => setTargetPrice(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="tx-sl">
                    Stop Loss Price ({market === "INDIA" ? "INR" : "USD"}) *
                  </Label>
                  <Input
                    id="tx-sl"
                    type="number"
                    step="any"
                    min="0.000001"
                    placeholder="Required stop loss price"
                    value={stopLossPrice}
                    onChange={(e) => setStopLossPrice(e.target.value)}
                    required
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="tx-date">Transaction Date *</Label>
                <Input
                  id="tx-date"
                  type="datetime-local"
                  value={transactionDate}
                  onChange={(e) => setTransactionDate(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tx-notes">
                  {tradeType === "BUY" ? "Comment / Reason to Buy *" : "Notes (Optional)"}
                </Label>
                <Input
                  id="tx-notes"
                  minLength={tradeType === "BUY" ? 3 : undefined}
                  placeholder={
                    tradeType === "BUY"
                      ? "Required: buy rationale, setup, or catalyst..."
                      : "Optional sale note"
                  }
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  required={tradeType === "BUY"}
                />
              </div>
            </div>

            <div className="rounded-md border border-border bg-muted/40 p-3 text-xs">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Gross Trade Value:</span>
                <span className="font-mono font-medium">
                  {formatMoneyUi(tradePreview.gross, market === "INDIA" ? "INR" : "USD")}
                </span>
              </div>
              <div className="mt-1 flex justify-between font-semibold">
                <span>
                  {tradeType === "BUY" ? "Total Cash Debit (Gross + Charges):" : "Net Cash Proceeds (Gross - Charges):"}
                </span>
                <span className="font-mono">
                  {formatMoneyUi(tradePreview.net, market === "INDIA" ? "INR" : "USD")}
                </span>
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setTradeModalOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={submittingTrade || (tradeType === "SELL" && !selectedSellHolding)}
              >
                {submittingTrade ? "Posting..." : `Confirm ${tradeType}`}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Inspect Transaction Dialog */}
      <Dialog open={Boolean(selectedTxn)} onOpenChange={(o) => !o && setSelectedTxn(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Transaction Audit Details</DialogTitle>
            <DialogDescription>{selectedTxn?.transactionRef}</DialogDescription>
          </DialogHeader>
          {selectedTxn && (
            <div className="space-y-2 text-xs">
              <div className="grid grid-cols-2 gap-2 rounded-md border border-border p-3">
                <div>
                  <span className="text-muted-foreground">Owner:</span>{" "}
                  <strong>{selectedTxn.user.fullName}</strong>
                </div>
                <div>
                  <span className="text-muted-foreground">Recorded By:</span>{" "}
                  <strong>{selectedTxn.createdBy.fullName}</strong>
                </div>
                <div>
                  <span className="text-muted-foreground">Stock:</span>{" "}
                  <strong>
                    {selectedTxn.stock.symbol} ({selectedTxn.stock.exchange.code})
                  </strong>
                </div>
                <div>
                  <span className="text-muted-foreground">Status:</span>{" "}
                  <strong>{selectedTxn.status}</strong>
                </div>
                <div>
                  <span className="text-muted-foreground">Gross:</span>{" "}
                  <span className="font-mono">
                    {formatMoneyUi(selectedTxn.grossAmount, selectedTxn.currency)}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground">Charges:</span>{" "}
                  <span className="font-mono">
                    {formatMoneyUi(selectedTxn.charges, selectedTxn.currency)}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground">Net Amount:</span>{" "}
                  <span className="font-mono font-semibold">
                    {formatMoneyUi(selectedTxn.netAmount, selectedTxn.currency)}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground">Cost Basis Used:</span>{" "}
                  <span className="font-mono">
                    {selectedTxn.costBasisUsed
                      ? formatMoneyUi(selectedTxn.costBasisUsed, selectedTxn.currency)
                      : "—"}
                  </span>
                </div>
                {selectedTxn.targetPrice && (
                  <div>
                    <span className="text-muted-foreground">Target Price:</span>{" "}
                    <span className="font-mono text-profit">
                      {formatMoneyUi(selectedTxn.targetPrice, selectedTxn.currency)}
                    </span>
                  </div>
                )}
                {selectedTxn.stopLossPrice && (
                  <div>
                    <span className="text-muted-foreground">Stop Loss:</span>{" "}
                    <span className="font-mono text-loss">
                      {formatMoneyUi(selectedTxn.stopLossPrice, selectedTxn.currency)}
                    </span>
                  </div>
                )}
              </div>
              {selectedTxn.notes && (
                <div className="rounded-md bg-muted/40 p-2.5">
                  <span className="font-semibold">Notes:</span> {selectedTxn.notes}
                </div>
              )}
              {selectedTxn.correctionsAsOriginal.length > 0 && (
                <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5">
                  <div className="font-semibold text-amber-500">Correction / Reversal History</div>
                  {selectedTxn.correctionsAsOriginal.map((c) => (
                    <div key={c.id} className="mt-1">
                      {c.correctionRef} ({c.correctionType}) by {c.createdBy.fullName} on{" "}
                      {formatDateTimeUi(c.createdAt)} — Reason: {c.reason}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Reverse Transaction Confirmation Dialog */}
      <Dialog open={Boolean(correctTxn)} onOpenChange={(o) => !o && setCorrectTxn(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Auditable Transaction Reversal</DialogTitle>
            <DialogDescription>
              Reversing {correctTxn?.transactionRef} preserves the original record as REVERSED, posts an
              offsetting cash ledger entry, and recalculates holdings &amp; cost basis.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmitReversal} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="rev-reason">Reversal Reason (Mandatory Audit Note)</Label>
              <Textarea
                id="rev-reason"
                minLength={5}
                placeholder="Explain why this entry is being reversed..."
                value={correctionReason}
                onChange={(e) => setCorrectionReason(e.target.value)}
                required
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCorrectTxn(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="destructive" disabled={submittingCorrection}>
                {submittingCorrection ? "Reversing..." : "Confirm Reversal"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <StockTransactionsDialog
        stock={historyStock}
        open={Boolean(historyStock)}
        onOpenChange={(o) => !o && setHistoryStock(null)}
      />
    </TerminalShell>
  );
}

export default function TransactionsPage() {
  return (
    <Suspense fallback={<div className="p-6 text-xs text-muted-foreground">Loading transactions...</div>}>
      <TransactionsPageContent />
    </Suspense>
  );
}
