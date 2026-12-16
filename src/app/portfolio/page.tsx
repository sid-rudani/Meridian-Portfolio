"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AlertCircle } from "lucide-react";
import { useAuth } from "@/components/auth-context";
import { TerminalShell } from "@/components/terminal-shell";
import { RefreshPricesButton } from "@/components/refresh-prices-button";
import { UserPortfolioData, UserPortfolioView } from "@/components/portfolio-view";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/primitives";

export default function MyPortfolioPage() {
  const { user, hasPermission } = useAuth();
  const [data, setData] = useState<UserPortfolioData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadPortfolio = useCallback(async () => {
    if (!user) return;
    try {
      const res = await fetch(`/api/portfolios/${user.id}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Failed to load portfolio");
      setData(json);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load portfolio");
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (user) loadPortfolio();
  }, [user, loadPortfolio]);

  return (
    <TerminalShell
      title="My Portfolio"
      subtitle="Independent INR & USD wallets, holdings, realized and unrealized P&L"
      actions={
        hasPermission("market:refresh") ? (
          <RefreshPricesButton
            lastRefreshedAt={data?.lastValuationRefreshAt}
            onRefreshed={loadPortfolio}
          />
        ) : null
      }
    >
      {loading ? (
        <div className="space-y-4">
          <Skeleton className="h-24" />
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <Skeleton className="h-48" />
            <Skeleton className="h-48" />
          </div>
          <Skeleton className="h-72" />
        </div>
      ) : error ? (
        <Card className="border-destructive/40">
          <CardContent className="flex items-center gap-2 p-6 text-xs text-destructive">
            <AlertCircle className="h-4 w-4" />
            <span>{error}</span>
          </CardContent>
        </Card>
      ) : (
        data && <UserPortfolioView data={data} onPositionUpdated={loadPortfolio} />
      )}
    </TerminalShell>
  );
}
