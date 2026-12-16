"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AlertCircle, ArrowLeft } from "lucide-react";
import { useAuth } from "@/components/auth-context";
import { TerminalShell } from "@/components/terminal-shell";
import { RefreshPricesButton } from "@/components/refresh-prices-button";
import { UserPortfolioData, UserPortfolioView } from "@/components/portfolio-view";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/primitives";

export default function UserPortfolioDetailPage() {
  const params = useParams<{ id: string }>();
  const userId = params?.id;
  const { hasPermission } = useAuth();
  const [data, setData] = useState<UserPortfolioData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadPortfolio = useCallback(async () => {
    if (!userId) return;
    try {
      const res = await fetch(`/api/portfolios/${userId}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Unable to load user portfolio");
      setData(json);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load user portfolio");
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    loadPortfolio();
  }, [loadPortfolio]);

  return (
    <TerminalShell
      title={data ? `Portfolio — ${data.user.fullName}` : "Individual Portfolio"}
      subtitle="Detailed INR & USD holdings, cash balances, and P&L breakdown"
      actions={
        <div className="flex items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link href="/dashboard">
              <ArrowLeft className="h-3.5 w-3.5" />
              Global Pool
            </Link>
          </Button>
          {hasPermission("market:refresh") && (
            <RefreshPricesButton
              lastRefreshedAt={data?.lastValuationRefreshAt}
              onRefreshed={loadPortfolio}
            />
          )}
        </div>
      }
    >
      {loading ? (
        <div className="space-y-4">
          <Skeleton className="h-24" />
          <Skeleton className="h-64" />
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
