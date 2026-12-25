"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowUpDown,
  History,
  MessageSquare,
  Search,
  XCircle,
} from "lucide-react";
import { useAuth } from "@/components/auth-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/primitives";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { CurrencyBadge, PnlText } from "@/components/pnl-display";
import { PositionCommentsDialog } from "@/components/position-comments-dialog";
import { SquareOffDialog } from "@/components/square-off-dialog";
import { StockTransactionsDialog } from "@/components/stock-transactions-dialog";
import { formatDateTimeUi, formatMoneyUi } from "@/lib/format-ui";

export interface HoldingRow {
  holdingId: string;
  userId: string;
  ownerName: string;
  ownerUsername: string;
  stockId: string;
  symbol: string;
  yahooSymbol: string;
  stockName: string;
  exchange: string;
  market: "INDIA" | "US";
  currency: "INR" | "USD";
  quantity: string;
  averageCostPrice: string;
  currentLtp: string;
  ltpSource: string;
  ltpTimestamp: string | null;
  ltpIsStale: boolean;
  investedValue: string;
  currentMarketValue: string;
  unrealizedPnl: string;
  unrealizedPnlPercent: string;
  realizedPnl: string;
  targetPrice?: string | null;
  stopLossPrice?: string | null;
  rationale?: string | null;
  commentCount?: number;
}

type SortKey = "symbol" | "marketValue" | "unrealizedPnl" | "unrealizedPnlPercent" | "exchange";

export function HoldingsTable({
  holdings,
  showOwner = false,
  defaultMarket = "ALL",
  onPositionUpdated,
}: {
  holdings: HoldingRow[];
  showOwner?: boolean;
  defaultMarket?: "ALL" | "INDIA" | "US";
  onPositionUpdated?: () => Promise<void> | void;
}) {
  const { user, hasPermission } = useAuth();
  const canTradeAny = hasPermission("transactions:create_any");
  const canTradeOwn = hasPermission("transactions:create_own");
  const canViewAllTxns = hasPermission("transactions:view_all");

  const [search, setSearch] = useState("");
  const [marketFilter, setMarketFilter] = useState<"ALL" | "INDIA" | "US">(defaultMarket);
  const [exchangeFilter, setExchangeFilter] = useState("ALL");
  const [pnlFilter, setPnlFilter] = useState<"ALL" | "PROFIT" | "LOSS">("ALL");
  const [sortKey, setSortKey] = useState<SortKey>("marketValue");
  const [sortAsc, setSortAsc] = useState(false);

  const [activeHoldingId, setActiveHoldingId] = useState<string | null>(null);
  const [squareOffHolding, setSquareOffHolding] = useState<HoldingRow | null>(null);
  const [historyStock, setHistoryStock] = useState<{
    stockId: string;
    symbol: string;
    exchange: string;
    stockName: string;
    currency: "INR" | "USD";
    userId?: string;
    ownerName?: string;
  } | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return holdings
      .filter((h) => {
        if (marketFilter !== "ALL" && h.market !== marketFilter) return false;
        if (exchangeFilter !== "ALL" && h.exchange !== exchangeFilter) return false;
        if (pnlFilter === "PROFIT" && Number(h.unrealizedPnl) <= 0) return false;
        if (pnlFilter === "LOSS" && Number(h.unrealizedPnl) >= 0) return false;
        if (q) {
          const hay = `${h.symbol} ${h.stockName} ${h.ownerName} ${h.ownerUsername}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        let cmp = 0;
        if (sortKey === "symbol") cmp = a.symbol.localeCompare(b.symbol);
        else if (sortKey === "exchange") cmp = a.exchange.localeCompare(b.exchange);
        else if (sortKey === "marketValue")
          cmp = Number(a.currentMarketValue) - Number(b.currentMarketValue);
        else if (sortKey === "unrealizedPnl")
          cmp = Number(a.unrealizedPnl) - Number(b.unrealizedPnl);
        else if (sortKey === "unrealizedPnlPercent")
          cmp = Number(a.unrealizedPnlPercent) - Number(b.unrealizedPnlPercent);
        return sortAsc ? cmp : -cmp;
      });
  }, [holdings, search, marketFilter, exchangeFilter, pnlFilter, sortKey, sortAsc]);

  function toggleSort(key: SortKey) {
    if (sortKey === key) setSortAsc((p) => !p);
    else {
      setSortKey(key);
      setSortAsc(false);
    }
  }

  function openStockHistory(h: HoldingRow) {
    setHistoryStock({
      stockId: h.stockId,
      symbol: h.symbol,
      exchange: h.exchange,
      stockName: h.stockName,
      currency: h.currency,
      userId: canViewAllTxns ? h.userId : user?.id,
      ownerName: canViewAllTxns ? h.ownerName : user?.fullName,
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            placeholder="Filter by symbol, company, or owner..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-8"
          />
        </div>
        <Select
          value={marketFilter}
          onChange={(e) => setMarketFilter(e.target.value as "ALL" | "INDIA" | "US")}
          className="w-36"
        >
          <option value="ALL">All Markets</option>
          <option value="INDIA">India (INR)</option>
          <option value="US">US (USD)</option>
        </Select>
        <Select
          value={exchangeFilter}
          onChange={(e) => setExchangeFilter(e.target.value)}
          className="w-36"
        >
          <option value="ALL">All Exchanges</option>
          <option value="NSE">NSE</option>
          <option value="BSE">BSE</option>
          <option value="NYSE">NYSE</option>
          <option value="NASDAQ">NASDAQ</option>
        </Select>
        <Select
          value={pnlFilter}
          onChange={(e) => setPnlFilter(e.target.value as "ALL" | "PROFIT" | "LOSS")}
          className="w-36"
        >
          <option value="ALL">All P&amp;L</option>
          <option value="PROFIT">Gainers Only</option>
          <option value="LOSS">Losers Only</option>
        </Select>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
          No holdings match the active filters.
        </div>
      ) : (
        <div className="rounded-lg border border-border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                {showOwner && <TableHead>Owner</TableHead>}
                <TableHead>
                  <button
                    type="button"
                    onClick={() => toggleSort("symbol")}
                    className="inline-flex items-center gap-1 hover:text-foreground"
                  >
                    Stock <ArrowUpDown className="h-3 w-3" />
                  </button>
                </TableHead>
                <TableHead className="text-right">Qty</TableHead>
                <TableHead className="text-right">Avg Cost</TableHead>
                <TableHead className="text-right">Current LTP</TableHead>
                <TableHead className="text-right">Target / SL</TableHead>
                <TableHead className="text-right">Invested</TableHead>
                <TableHead className="text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort("marketValue")}
                    className="inline-flex items-center gap-1 hover:text-foreground"
                  >
                    Market Value <ArrowUpDown className="h-3 w-3" />
                  </button>
                </TableHead>
                <TableHead className="text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort("unrealizedPnl")}
                    className="inline-flex items-center gap-1 hover:text-foreground"
                  >
                    Unrealized P&amp;L <ArrowUpDown className="h-3 w-3" />
                  </button>
                </TableHead>
                <TableHead className="text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort("unrealizedPnlPercent")}
                    className="inline-flex items-center gap-1 hover:text-foreground"
                  >
                    P&amp;L % <ArrowUpDown className="h-3 w-3" />
                  </button>
                </TableHead>
                <TableHead>
                  <button
                    type="button"
                    onClick={() => toggleSort("exchange")}
                    className="inline-flex items-center gap-1 hover:text-foreground"
                  >
                    Exchange <ArrowUpDown className="h-3 w-3" />
                  </button>
                </TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((h) => {
                const canSquareOff =
                  canTradeAny || (canTradeOwn && user?.id === h.userId);
                const canViewStockTrades =
                  canViewAllTxns || user?.id === h.userId;

                return (
                  <TableRow key={h.holdingId}>
                    {showOwner && (
                      <TableCell>
                        <div className="font-medium">{h.ownerName}</div>
                        <div className="font-mono text-[10px] text-muted-foreground">
                          @{h.ownerUsername}
                        </div>
                      </TableCell>
                    )}
                    <TableCell>
                      <div className="flex items-center gap-1.5">
                        {canViewStockTrades ? (
                          <button
                            type="button"
                            onClick={() => openStockHistory(h)}
                            className="font-mono font-semibold text-primary hover:underline"
                            title="View all Buy & Sell transactions for this stock"
                          >
                            {h.symbol}
                          </button>
                        ) : (
                          <span className="font-mono font-semibold">{h.symbol}</span>
                        )}
                        <CurrencyBadge currency={h.currency} />
                      </div>
                      <div className="max-w-[180px] truncate text-[11px] text-muted-foreground">
                        {h.stockName}
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums">
                      {Number(h.quantity).toLocaleString("en-IN", { maximumFractionDigits: 4 })}
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums">
                      {formatMoneyUi(h.averageCostPrice, h.currency)}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center justify-end gap-1 font-mono tabular-nums">
                        {h.ltpIsStale && (
                          <span
                            title={`Quote status: ${h.ltpSource}. Last sync: ${formatDateTimeUi(
                              h.ltpTimestamp
                            )}`}
                          >
                            <AlertTriangle className="h-3 w-3 text-amber-500" />
                          </span>
                        )}
                        <span>{formatMoneyUi(h.currentLtp, h.currency)}</span>
                      </div>
                      <div className="text-[10px] text-muted-foreground">
                        {h.ltpSource === "NO_YAHOO_QUOTE"
                          ? "Refresh / Manual"
                          : h.ltpSource === "MANUAL_ENTRY"
                          ? "Manual LTP"
                          : h.ltpSource === "TRADINGVIEW"
                          ? h.ltpIsStale
                            ? "Stale (TV)"
                            : "TradingView LTP"
                          : h.ltpIsStale
                          ? "Stale quote"
                          : "Yahoo LTP"}
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-mono text-[11px] tabular-nums">
                      <div className="text-profit">
                        T: {h.targetPrice ? formatMoneyUi(h.targetPrice, h.currency) : "—"}
                      </div>
                      <div className="text-loss">
                        SL: {h.stopLossPrice ? formatMoneyUi(h.stopLossPrice, h.currency) : "—"}
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums">
                      {formatMoneyUi(h.investedValue, h.currency)}
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums font-medium">
                      {formatMoneyUi(h.currentMarketValue, h.currency)}
                    </TableCell>
                    <TableCell className="text-right">
                      <PnlText value={h.unrealizedPnl} currency={h.currency} />
                    </TableCell>
                    <TableCell className="text-right">
                      <PnlText
                        value={h.unrealizedPnl}
                        currency={h.currency}
                        percent={h.unrealizedPnlPercent}
                        className="text-xs"
                      />
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="font-mono text-[10px]">
                        {h.exchange}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center gap-1">
                        {canViewStockTrades && (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            title="View Buy & Sell Transactions"
                            onClick={() => openStockHistory(h)}
                          >
                            <History className="h-3.5 w-3.5 text-primary" />
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          title="Open Position Comments & SL Revision"
                          onClick={() => setActiveHoldingId(h.holdingId)}
                        >
                          <MessageSquare className="h-3.5 w-3.5" />
                          <span>{h.commentCount ?? 0}</span>
                        </Button>
                        {canSquareOff && (
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            title="Square Off Position"
                            onClick={() => setSquareOffHolding(h)}
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            <span>Square Off</span>
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      <PositionCommentsDialog
        holdingId={activeHoldingId}
        open={Boolean(activeHoldingId)}
        onOpenChange={(o) => !o && setActiveHoldingId(null)}
        onUpdated={onPositionUpdated}
      />

      <SquareOffDialog
        holding={squareOffHolding}
        open={Boolean(squareOffHolding)}
        onOpenChange={(o) => !o && setSquareOffHolding(null)}
        onCompleted={onPositionUpdated}
      />

      <StockTransactionsDialog
        stock={historyStock}
        open={Boolean(historyStock)}
        onOpenChange={(o) => !o && setHistoryStock(null)}
      />
    </div>
  );
}
