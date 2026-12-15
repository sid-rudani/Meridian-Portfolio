"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Plus, RefreshCw, Search, ShoppingCart, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/components/auth-context";
import { TerminalShell } from "@/components/terminal-shell";
import { RefreshPricesButton } from "@/components/refresh-prices-button";
import { CurrencyBadge } from "@/components/pnl-display";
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

interface WatchlistItem {
  id: string;
  stockId: string;
  symbol: string;
  yahooSymbol: string;
  stockName: string;
  market: "INDIA" | "US";
  currency: "INR" | "USD";
  exchange: "NSE" | "BSE" | "NYSE" | "NASDAQ";
  targetPrice: string;
  stopLossPrice: string;
  comment: string;
  currentLtp: string | null;
  previousClose: string | null;
  ltpSource: string | null;
  ltpTimestamp: string | null;
  ltpIsStale: boolean;
  addedBy: { id: string; username: string; fullName: string };
  createdAt: string;
}

interface SearchHit {
  yahooSymbol: string;
  symbol: string;
  name: string;
  exchange: "NSE" | "BSE" | "NYSE" | "NASDAQ";
  market: "INDIA" | "US";
  currency: "INR" | "USD";
}

export default function WatchlistPage() {
  const { hasPermission } = useAuth();
  const canManage = hasPermission("watchlist:manage");
  const canTrade =
    hasPermission("transactions:create_own") || hasPermission("transactions:create_any");

  const [items, setItems] = useState<WatchlistItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchFilter, setSearchFilter] = useState("");
  const [marketFilter, setMarketFilter] = useState("ALL");

  // Add modal state
  const [addOpen, setAddOpen] = useState(false);
  const [market, setMarket] = useState<"INDIA" | "US">("INDIA");
  const [exchangeCode, setExchangeCode] = useState<"NSE" | "BSE" | "NYSE" | "NASDAQ">("NSE");
  const [symbol, setSymbol] = useState("");
  const [stockName, setStockName] = useState("");
  const [targetPrice, setTargetPrice] = useState("");
  const [stopLossPrice, setStopLossPrice] = useState("");
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Live Yahoo lookup inside modal
  const [lookingUp, setLookingUp] = useState(false);
  const [livePreview, setLivePreview] = useState<{ price: string; name?: string } | null>(null);
  const [searchResults, setSearchResults] = useState<SearchHit[]>([]);
  const [searchingYahoo, setSearchingYahoo] = useState(false);

  const loadWatchlist = useCallback(async () => {
    try {
      const res = await fetch("/api/watchlist", { cache: "no-store", credentials: "include" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Failed to load watchlist");
      setItems(json.items ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load watchlist");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadWatchlist();
  }, [loadWatchlist]);

  function handleMarketChange(next: "INDIA" | "US") {
    setMarket(next);
    setExchangeCode(next === "INDIA" ? "NSE" : "NASDAQ");
    setLivePreview(null);
  }

  async function handleYahooSearch(q: string) {
    setSymbol(q);
    setLivePreview(null);
    if (q.trim().length < 2) {
      setSearchResults([]);
      return;
    }
    setSearchingYahoo(true);
    try {
      const res = await fetch(`/api/market-data/search?q=${encodeURIComponent(q.trim())}`, {
        credentials: "include",
      });
      if (res.ok) {
        const json = await res.json();
        setSearchResults(json.results ?? []);
      }
    } catch {
      setSearchResults([]);
    } finally {
      setSearchingYahoo(false);
    }
  }

  async function handleFetchLiveQuote(sym = symbol, ex = exchangeCode) {
    if (!sym.trim()) return;
    setLookingUp(true);
    try {
      const res = await fetch(
        `/api/market-data/quote?symbol=${encodeURIComponent(sym.trim())}&exchange=${ex}`,
        { credentials: "include" }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Yahoo quote unavailable");
      setLivePreview({ price: json.quote.price, name: json.quote.name });
      if (json.quote.name && !stockName) {
        setStockName(json.quote.name);
      }
      toast.success(`Live Yahoo LTP: ${json.quote.price}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Yahoo Finance lookup failed");
    } finally {
      setLookingUp(false);
    }
  }

  async function handleAddWatchlist(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch("/api/watchlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          market,
          exchangeCode,
          symbol: symbol.trim().toUpperCase(),
          stockName: stockName.trim() || undefined,
          targetPrice,
          stopLossPrice,
          comment,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Failed to add to watchlist");
      toast.success(`Added ${json.item.stock.yahooSymbol} to global watchlist`);
      setAddOpen(false);
      setSymbol("");
      setStockName("");
      setTargetPrice("");
      setStopLossPrice("");
      setComment("");
      setLivePreview(null);
      setSearchResults([]);
      await loadWatchlist();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to add stock");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRemove(id: string, yahooSymbol: string) {
    try {
      const res = await fetch(`/api/watchlist/${id}`, {
        method: "DELETE",
        credentials: "include",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Failed to remove item");
      toast.success(`Removed ${yahooSymbol} from watchlist`);
      await loadWatchlist();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Remove failed");
    }
  }

  const filtered = items.filter((item) => {
    if (marketFilter !== "ALL" && item.market !== marketFilter) return false;
    const q = searchFilter.trim().toLowerCase();
    if (!q) return true;
    return `${item.symbol} ${item.stockName} ${item.comment} ${item.addedBy.fullName}`
      .toLowerCase()
      .includes(q);
  });

  const latestSync = items.reduce<string | null>((acc, cur) => {
    if (!cur.ltpTimestamp) return acc;
    if (!acc || new Date(cur.ltpTimestamp) > new Date(acc)) return cur.ltpTimestamp;
    return acc;
  }, null);

  return (
    <TerminalShell
      title="Global Watchlist"
      subtitle="Shared investment pool watchlist with live Yahoo Finance prices, Target, Stop Loss, and buy rationale"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {hasPermission("market:refresh") && (
            <RefreshPricesButton lastRefreshedAt={latestSync} onRefreshed={loadWatchlist} />
          )}
          {canManage && (
            <Button type="button" size="sm" onClick={() => setAddOpen(true)}>
              <Plus className="h-3.5 w-3.5" /> Add Stock
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              placeholder="Filter watchlist by symbol, company, comment, or member..."
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              className="pl-8"
            />
          </div>
          <Select
            value={marketFilter}
            onChange={(e) => setMarketFilter(e.target.value)}
            className="w-40"
          >
            <option value="ALL">All Markets</option>
            <option value="INDIA">India (INR)</option>
            <option value="US">US (USD)</option>
          </Select>
        </div>

        {loading ? (
          <Skeleton className="h-80 w-full" />
        ) : filtered.length === 0 ? (
          <Card className="border-dashed">
            <CardContent className="p-8 text-center text-xs text-muted-foreground">
              No stocks on the global watchlist yet.
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Stock</TableHead>
                    <TableHead>Exchange</TableHead>
                    <TableHead className="text-right">Live LTP (Yahoo)</TableHead>
                    <TableHead className="text-right">Target</TableHead>
                    <TableHead className="text-right">Stop Loss</TableHead>
                    <TableHead>Reason / Thesis</TableHead>
                    <TableHead>Added By</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell>
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-semibold">{item.symbol}</span>
                          <CurrencyBadge currency={item.currency} />
                        </div>
                        <div className="max-w-[180px] truncate text-[11px] text-muted-foreground">
                          {item.stockName}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="font-mono text-[10px]">
                          {item.exchange}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        {item.currentLtp ? (
                          <div>
                            <div className="font-mono font-semibold tabular-nums">
                              {formatMoneyUi(item.currentLtp, item.currency)}
                            </div>
                            <div className="text-[10px] text-muted-foreground">
                              {formatDateTimeUi(item.ltpTimestamp)}
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">Click Refresh</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums font-semibold text-profit">
                        {formatMoneyUi(item.targetPrice, item.currency)}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums font-semibold text-loss">
                        {formatMoneyUi(item.stopLossPrice, item.currency)}
                      </TableCell>
                      <TableCell className="max-w-xs text-xs">{item.comment}</TableCell>
                      <TableCell>
                        <div className="text-xs">{item.addedBy.fullName}</div>
                        <div className="font-mono text-[10px] text-muted-foreground">
                          @{item.addedBy.username}
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center gap-1">
                          {canTrade && (
                            <Button asChild size="sm" variant="outline">
                              <Link
                                href={`/transactions?buySymbol=${encodeURIComponent(
                                  item.symbol
                                )}&market=${item.market}&exchange=${
                                  item.exchange
                                }&stockName=${encodeURIComponent(
                                  item.stockName
                                )}&target=${item.targetPrice}&sl=${
                                  item.stopLossPrice
                                }&notes=${encodeURIComponent(item.comment)}&price=${
                                  item.currentLtp ?? ""
                                }`}
                              >
                                <ShoppingCart className="h-3.5 w-3.5" /> Buy
                              </Link>
                            </Button>
                          )}
                          {canManage && (
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              title="Remove from Watchlist"
                              onClick={() => handleRemove(item.id, item.yahooSymbol)}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-destructive" />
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
      </div>

      {/* Add Stock to Watchlist Dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Add Stock to Global Watchlist</DialogTitle>
            <DialogDescription>
              Comment/reason, Target price, and Stop Loss are required. Quotes sync directly from Yahoo Finance.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAddWatchlist} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Market</Label>
                <Select
                  value={market}
                  onChange={(e) => handleMarketChange(e.target.value as "INDIA" | "US")}
                >
                  <option value="INDIA">India (INR)</option>
                  <option value="US">United States (USD)</option>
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

            <div className="space-y-1.5">
              <Label htmlFor="wl-symbol">Stock Symbol (Yahoo Search)</Label>
              <div className="flex gap-2">
                <Input
                  id="wl-symbol"
                  placeholder={market === "INDIA" ? "e.g. TATAMOTORS, INFY" : "e.g. NVDA, META"}
                  value={symbol}
                  onChange={(e) => handleYahooSearch(e.target.value)}
                  required
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => handleFetchLiveQuote()}
                  disabled={lookingUp || !symbol.trim()}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${lookingUp ? "animate-spin" : ""}`} />
                  Fetch LTP
                </Button>
              </div>
              {searchingYahoo && (
                <div className="text-[11px] text-muted-foreground">Searching Yahoo Finance...</div>
              )}
              {searchResults.length > 0 && (
                <div className="max-h-32 overflow-y-auto rounded-md border border-border bg-muted/30 p-1">
                  {searchResults.map((hit) => (
                    <button
                      key={hit.yahooSymbol}
                      type="button"
                      onClick={() => {
                        setMarket(hit.market);
                        setExchangeCode(hit.exchange);
                        setSymbol(hit.symbol);
                        setStockName(hit.name);
                        setSearchResults([]);
                        handleFetchLiveQuote(hit.symbol, hit.exchange);
                      }}
                      className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-xs hover:bg-accent"
                    >
                      <span>
                        <strong className="font-mono">{hit.symbol}</strong> — {hit.name}
                      </span>
                      <Badge variant="outline" className="text-[10px]">
                        {hit.exchange}
                      </Badge>
                    </button>
                  ))}
                </div>
              )}
              {livePreview && (
                <div className="rounded bg-primary/10 px-2.5 py-1.5 text-xs text-primary">
                  Yahoo Finance LTP: <strong className="font-mono">{livePreview.price}</strong>{" "}
                  {livePreview.name ? `(${livePreview.name})` : ""}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="wl-name">Company Name</Label>
              <Input
                id="wl-name"
                placeholder="Auto-filled from Yahoo Finance or enter manually"
                value={stockName}
                onChange={(e) => setStockName(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="wl-target">Target Price ({market === "INDIA" ? "INR" : "USD"}) *</Label>
                <Input
                  id="wl-target"
                  type="number"
                  step="any"
                  min="0.000001"
                  value={targetPrice}
                  onChange={(e) => setTargetPrice(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="wl-sl">Stop Loss Price ({market === "INDIA" ? "INR" : "USD"}) *</Label>
                <Input
                  id="wl-sl"
                  type="number"
                  step="any"
                  min="0.000001"
                  value={stopLossPrice}
                  onChange={(e) => setStopLossPrice(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="wl-comment">Comment / Reason to Watch or Buy *</Label>
              <Textarea
                id="wl-comment"
                minLength={3}
                placeholder="Required: setup, valuation thesis, catalyst, or technical trigger..."
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                required
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? "Adding..." : "Add to Watchlist"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </TerminalShell>
  );
}
