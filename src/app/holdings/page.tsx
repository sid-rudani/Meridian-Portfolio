"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AlertCircle } from "lucide-react";
import { useAuth } from "@/components/auth-context";
import { TerminalShell } from "@/components/terminal-shell";
import { RefreshPricesButton } from "@/components/refresh-prices-button";
import { HoldingRow, HoldingsTable } from "@/components/holdings-table";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/primitives";

export default function HoldingsPage() {
  const { user, hasPermission } = useAuth();
  const canViewAll = hasPermission("portfolio:view_all");

  const [tab, setTab] = useState<"MY_PORTFOLIO" | "POOL_POSITIONS">("MY_PORTFOLIO");
  const [holdings, setHoldings] = useState<HoldingRow[]>([]);
  const [poolPositions, setPoolPositions] = useState<HoldingRow[]>([]);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadHoldings = useCallback(async () => {
    if (!user) return;
    try {
      const endpoint = canViewAll ? "/api/dashboard/global" : `/api/portfolios/${user.id}`;
      const [portRes, poolRes] = await Promise.all([
        fetch(endpoint, { cache: "no-store", credentials: "include" }),
        fetch("/api/positions", { cache: "no-store", credentials: "include" }),
      ]);

      const portJson = await portRes.json();
      if (!portRes.ok) throw new Error(portJson?.error?.message ?? "Failed to fetch holdings");
      setHoldings(canViewAll ? portJson.allHoldings ?? [] : portJson.holdings ?? []);
      setLastRefreshedAt(portJson.lastValuationRefreshAt ?? null);

      if (poolRes.ok) {
        const poolJson = await poolRes.json();
        setPoolPositions(
          (poolJson.positions ?? []).map((p: HoldingRow & { comments?: unknown[] }) => ({
            ...p,
            commentCount: p.comments?.length ?? 0,
            realizedPnl: "0.00",
          }))
        );
      }

      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load holdings");
    } finally {
      setLoading(false);
    }
  }, [user, canViewAll]);

  useEffect(() => {
    if (user) loadHoldings();
  }, [user, loadHoldings]);

  const displayedHoldings = tab === "MY_PORTFOLIO" ? holdings : poolPositions;
  const showOwnerCol = tab === "POOL_POSITIONS" || canViewAll;

  return (
    <TerminalShell
      title="Holdings & Open Positions"
      subtitle="Indian (NSE/BSE) & US (NYSE/NASDAQ) positions, Target/SL tracking, and collaborative position notes"
      actions={
        hasPermission("market:refresh") ? (
          <RefreshPricesButton lastRefreshedAt={lastRefreshedAt} onRefreshed={loadHoldings} />
        ) : null
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={tab === "MY_PORTFOLIO" ? "default" : "outline"}
            onClick={() => setTab("MY_PORTFOLIO")}
          >
            {canViewAll ? "All Portfolio Holdings" : "My Holdings"}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={tab === "POOL_POSITIONS" ? "default" : "outline"}
            onClick={() => setTab("POOL_POSITIONS")}
          >
            Pool Open Positions (SL &amp; Comments)
          </Button>
        </div>

        {loading ? (
          <Skeleton className="h-96 w-full" />
        ) : error ? (
          <Card className="border-destructive/40">
            <CardContent className="flex items-center gap-2 p-6 text-xs text-destructive">
              <AlertCircle className="h-4 w-4" />
              <span>{error}</span>
            </CardContent>
          </Card>
        ) : (
          <HoldingsTable
            holdings={displayedHoldings}
            showOwner={showOwnerCol}
            onPositionUpdated={loadHoldings}
          />
        )}
      </div>
    </TerminalShell>
  );
}
