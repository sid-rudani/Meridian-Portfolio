"use client";

import React, { useState } from "react";
import { Edit3, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ManualLtpDialog } from "@/components/manual-ltp-dialog";
import { formatDateTimeUi } from "@/lib/format-ui";
import { cn } from "@/lib/utils";

export function RefreshPricesButton({
  lastRefreshedAt,
  onRefreshed,
  includeFx = true,
  className,
}: {
  lastRefreshedAt?: string | null;
  onRefreshed?: () => Promise<void> | void;
  includeFx?: boolean;
  className?: string;
}) {
  const [loading, setLoading] = useState(false);
  const [statusLabel, setStatusLabel] = useState<string | null>(null);
  const [manualOpen, setManualOpen] = useState(false);

  async function handleRefresh() {
    setLoading(true);
    setStatusLabel(null);
    try {
      const res = await fetch("/api/market-data/refresh", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ force: true, includeFx }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error?.message ?? "Failed to refresh market prices");
      }

      if (data.failedCount > 0 && data.refreshedCount === 0) {
        toast.warning(
          `Market providers unavailable for ${data.failedCount} symbol(s). Use Manual LTP backup if needed.`
        );
        setStatusLabel("Retained stale quotes");
      } else if (data.failedCount > 0) {
        toast.warning(
          `Refreshed ${data.refreshedCount} quote(s); ${data.failedCount} retained as stale.`
        );
        setStatusLabel(`${data.refreshedCount} updated, ${data.failedCount} stale`);
      } else {
        toast.success(`Refreshed ${data.refreshedCount} live quote(s)`);
        setStatusLabel(`Synced ${data.refreshedCount} quotes`);
      }

      if (onRefreshed) {
        await onRefreshed();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Refresh failed";
      toast.error(msg);
      setStatusLabel("Refresh error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className={cn("flex items-center gap-2", className)}>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={handleRefresh}
        disabled={loading}
        className="border-primary/40 bg-primary/5 text-primary hover:bg-primary/15"
      >
        <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
        <span>{loading ? "Fetching LTP..." : "Refresh Prices"}</span>
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setManualOpen(true)}
        title="Manually enter or override LTP for all tracked stocks"
      >
        <Edit3 className="h-3.5 w-3.5" />
        <span>Manual LTP</span>
      </Button>
      <div className="hidden text-[11px] text-muted-foreground xl:flex xl:flex-col xl:leading-tight">
        <span>Last LTP: {formatDateTimeUi(lastRefreshedAt)}</span>
        <span className="text-[10px] opacity-80">
          {statusLabel ?? "TradingView / Yahoo / Manual"}
        </span>
      </div>

      <ManualLtpDialog
        open={manualOpen}
        onOpenChange={setManualOpen}
        onSaved={onRefreshed}
      />
    </div>
  );
}
