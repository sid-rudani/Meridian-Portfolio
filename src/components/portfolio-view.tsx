"use client";

import React from "react";
import Link from "next/link";
import { ArrowRight, Info } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CurrencyBadge, PnlText } from "@/components/pnl-display";
import { HoldingRow, HoldingsTable } from "@/components/holdings-table";
import { formatDateTimeUi, formatMoneyUi, formatRoleLabel } from "@/lib/format-ui";

export interface MarketSummaryData {
  market: "INDIA" | "US";
  currency: "INR" | "USD";
  totalDeposits: string;
  totalWithdrawals: string;
  availableCash: string;
  investedValue: string;
  currentHoldingsValue: string;
  totalPortfolioValue: string;
  realizedPnl: string;
  unrealizedPnl: string;
  totalPnl: string;
  totalPnlPercent: string;
  holdingsCount: number;
}

export interface ConsolidatedData {
  reportingCurrency: "INR";
  fx: {
    baseCurrency: "USD";
    quoteCurrency: "INR";
    rate: string;
    source: string;
    effectiveAt: string;
    disclaimer: string;
  };
  inrCash: string;
  usdCashInrEquivalent: string;
  totalCashInrEquivalent: string;
  inrHoldingsValue: string;
  usdHoldingsInrEquivalent: string;
  totalHoldingsInrEquivalent: string;
  totalPoolValueInrEquivalent: string;
  inrRealizedPnl: string;
  usdRealizedPnlInrEquivalent: string;
  totalRealizedPnlInrEquivalent: string;
  inrUnrealizedPnl: string;
  usdUnrealizedPnlInrEquivalent: string;
  totalUnrealizedPnlInrEquivalent: string;
  totalPnlInrEquivalent: string;
}

export interface UserPortfolioData {
  user: {
    id: string;
    username: string;
    fullName: string;
    email: string | null;
    isActive: boolean;
    roles: string[];
  };
  indianSummary: MarketSummaryData;
  usSummary: MarketSummaryData;
  consolidated: ConsolidatedData;
  holdings: HoldingRow[];
  lastValuationRefreshAt: string | null;
}

function MarketSummaryCard({ summary }: { summary: MarketSummaryData }) {
  const isIndia = summary.currency === "INR";
  return (
    <Card className={isIndia ? "border-amber-500/25" : "border-sky-500/25"}>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <div>
          <CardTitle className="flex items-center gap-2">
            <span>{isIndia ? "Indian Portfolio" : "US Portfolio"}</span>
            <CurrencyBadge currency={summary.currency} />
          </CardTitle>
          <CardDescription>
            {isIndia ? "NSE / BSE • Independent INR Wallet" : "NYSE / NASDAQ • Independent USD Wallet"}
          </CardDescription>
        </div>
        <div className="text-right">
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
            Total Valuation
          </div>
          <div className="font-mono text-lg font-bold tabular-nums">
            {formatMoneyUi(summary.totalPortfolioValue, summary.currency)}
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-2 gap-3 border-t border-border/70 pt-3 sm:grid-cols-3">
          <div>
            <div className="text-[11px] text-muted-foreground">Available Cash</div>
            <div className="font-mono text-xs font-semibold tabular-nums">
              {formatMoneyUi(summary.availableCash, summary.currency)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-muted-foreground">Invested Cost</div>
            <div className="font-mono text-xs font-semibold tabular-nums">
              {formatMoneyUi(summary.investedValue, summary.currency)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-muted-foreground">Holdings Value</div>
            <div className="font-mono text-xs font-semibold tabular-nums">
              {formatMoneyUi(summary.currentHoldingsValue, summary.currency)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-muted-foreground">Total Deposits</div>
            <div className="font-mono text-xs tabular-nums">
              {formatMoneyUi(summary.totalDeposits, summary.currency)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-muted-foreground">Total Withdrawals</div>
            <div className="font-mono text-xs tabular-nums">
              {formatMoneyUi(summary.totalWithdrawals, summary.currency)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-muted-foreground">Active Positions</div>
            <div className="font-mono text-xs tabular-nums">{summary.holdingsCount}</div>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2 rounded-md bg-muted/40 p-2.5">
          <div>
            <div className="text-[10px] uppercase text-muted-foreground">Realized P&amp;L</div>
            <PnlText value={summary.realizedPnl} currency={summary.currency} className="text-xs" />
          </div>
          <div>
            <div className="text-[10px] uppercase text-muted-foreground">Unrealized P&amp;L</div>
            <PnlText value={summary.unrealizedPnl} currency={summary.currency} className="text-xs" />
          </div>
          <div>
            <div className="text-[10px] uppercase text-muted-foreground">Total P&amp;L</div>
            <PnlText value={summary.totalPnl} currency={summary.currency} className="text-xs" />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export function UserPortfolioView({
  data,
  showActions = true,
  onPositionUpdated,
}: {
  data: UserPortfolioData;
  showActions?: boolean;
  onPositionUpdated?: () => Promise<void> | void;
}) {
  return (
    <div className="space-y-5">
      {/* User Summary Header */}
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-4 p-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold">{data.user.fullName}</h2>
              <span className="font-mono text-xs text-muted-foreground">@{data.user.username}</span>
              {data.user.roles.map((r) => (
                <Badge key={r} variant="secondary">
                  {formatRoleLabel(r)}
                </Badge>
              ))}
              <Badge variant={data.user.isActive ? "profit" : "destructive"}>
                {data.user.isActive ? "Active" : "Deactivated"}
              </Badge>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Last valuation refresh: {formatDateTimeUi(data.lastValuationRefreshAt)}
            </p>
          </div>
          {showActions && (
            <div className="flex flex-wrap items-center gap-2">
              <Button asChild variant="outline" size="sm">
                <Link href={`/wallets?userId=${data.user.id}`}>
                  Wallets &amp; Cash Ledger <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
              <Button asChild size="sm">
                <Link href={`/transactions?userId=${data.user.id}`}>
                  Trades &amp; Ledger <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Independent INR & USD Portfolios */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <MarketSummaryCard summary={data.indianSummary} />
        <MarketSummaryCard summary={data.usSummary} />
      </div>

      {/* Consolidated Reporting (Strict FX Disclosure) */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Consolidated Reporting View (INR Equivalent)</CardTitle>
              <CardDescription>
                Reporting-only aggregation using 1 USD = ₹{data.consolidated.fx.rate} (
                {data.consolidated.fx.source} as of {formatDateTimeUi(data.consolidated.fx.effectiveAt)})
              </CardDescription>
            </div>
            <Badge variant="outline" className="gap-1 text-[10px]">
              <Info className="h-3 w-3 text-primary" />
              Reporting Only — No Currency Conversion Executed
            </Badge>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div className="rounded-md border border-border/70 p-3">
              <div className="text-[11px] text-muted-foreground">Consolidated Portfolio Value</div>
              <div className="mt-1 font-mono text-base font-bold tabular-nums">
                {formatMoneyUi(data.consolidated.totalPoolValueInrEquivalent, "INR")}
              </div>
            </div>
            <div className="rounded-md border border-border/70 p-3">
              <div className="text-[11px] text-muted-foreground">Consolidated Cash (INR Eq.)</div>
              <div className="mt-1 font-mono text-sm font-semibold tabular-nums">
                {formatMoneyUi(data.consolidated.totalCashInrEquivalent, "INR")}
              </div>
              <div className="mt-0.5 text-[10px] text-muted-foreground">
                INR {formatMoneyUi(data.indianSummary.availableCash, "INR")} + USD{" "}
                {formatMoneyUi(data.usSummary.availableCash, "USD")}
              </div>
            </div>
            <div className="rounded-md border border-border/70 p-3">
              <div className="text-[11px] text-muted-foreground">Consolidated Realized P&amp;L</div>
              <div className="mt-1">
                <PnlText
                  value={data.consolidated.totalRealizedPnlInrEquivalent}
                  currency="INR"
                  className="text-sm font-semibold"
                />
              </div>
            </div>
            <div className="rounded-md border border-border/70 p-3">
              <div className="text-[11px] text-muted-foreground">Consolidated Unrealized P&amp;L</div>
              <div className="mt-1">
                <PnlText
                  value={data.consolidated.totalUnrealizedPnlInrEquivalent}
                  currency="INR"
                  className="text-sm font-semibold"
                />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Holdings Table */}
      <div className="space-y-2">
        <h3 className="text-sm font-semibold">Active Equity Holdings</h3>
        <HoldingsTable
          holdings={data.holdings}
          showOwner={false}
          onPositionUpdated={onPositionUpdated}
        />
      </div>
    </div>
  );
}
