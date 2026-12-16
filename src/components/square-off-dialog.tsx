"use client";

import React, { useEffect, useMemo, useState } from "react";
import Decimal from "decimal.js";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";
import { PnlText } from "@/components/pnl-display";
import { formatMoneyUi } from "@/lib/format-ui";
import type { HoldingRow } from "@/components/holdings-table";

export function SquareOffDialog({
  holding,
  open,
  onOpenChange,
  onCompleted,
}: {
  holding: HoldingRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCompleted?: () => Promise<void> | void;
}) {
  const [quantity, setQuantity] = useState("");
  const [pricePerShare, setPricePerShare] = useState("");
  const [charges, setCharges] = useState("0");
  const [transactionDate, setTransactionDate] = useState("");
  const [notes, setNotes] = useState("");
  const [fetchingLtp, setFetchingLtp] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (holding && open) {
      setQuantity(holding.quantity);
      setPricePerShare(holding.currentLtp);
      setCharges("0");
      setTransactionDate(new Date().toISOString().slice(0, 16));
      setNotes(`Square off ${holding.symbol} position`);
    }
  }, [holding, open]);

  const preview = useMemo(() => {
    if (!holding) return { netProceeds: "0.00", estPnl: "0.00" };
    try {
      const q = new Decimal(quantity || 0);
      const p = new Decimal(pricePerShare || 0);
      const c = new Decimal(charges || 0);
      const avg = new Decimal(holding.averageCostPrice || 0);
      const net = q.times(p).minus(c);
      const pnl = net.minus(q.times(avg));
      return { netProceeds: net.toFixed(2), estPnl: pnl.toFixed(2) };
    } catch {
      return { netProceeds: "0.00", estPnl: "0.00" };
    }
  }, [holding, quantity, pricePerShare, charges]);

  async function handleFetchLtp() {
    if (!holding) return;
    setFetchingLtp(true);
    try {
      const res = await fetch(
        `/api/market-data/quote?symbol=${encodeURIComponent(holding.symbol)}&exchange=${holding.exchange}`,
        { credentials: "include" }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Yahoo quote unavailable");
      setPricePerShare(json.quote.price);
      toast.success(`Live Yahoo LTP: ${json.quote.price}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to fetch live LTP");
    } finally {
      setFetchingLtp(false);
    }
  }

  async function handleSquareOff(e: React.FormEvent) {
    e.preventDefault();
    if (!holding) return;
    setSubmitting(true);
    try {
      const idempotencyKey =
        typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : undefined;
      const res = await fetch("/api/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          userId: holding.userId,
          type: "SELL",
          market: holding.market,
          exchangeCode: holding.exchange,
          symbol: holding.symbol,
          stockName: holding.stockName,
          quantity,
          pricePerShare,
          charges: charges || "0",
          transactionDate: new Date(transactionDate).toISOString(),
          notes: notes.trim() || `Square off ${holding.symbol}`,
          idempotencyKey,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Failed to square off position");
      toast.success(
        `Squared off ${quantity} ${holding.symbol} (${json.transaction.transactionRef})`
      );
      onOpenChange(false);
      if (onCompleted) await onCompleted();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Square off failed");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            Square Off {holding ? `${holding.symbol} (${holding.exchange})` : "Position"}
          </DialogTitle>
          <DialogDescription>
            {holding
              ? `Owner: ${holding.ownerName} • Held Qty: ${Number(
                  holding.quantity
                )} • Avg Cost: ${formatMoneyUi(holding.averageCostPrice, holding.currency)}`
              : ""}
          </DialogDescription>
        </DialogHeader>

        {holding && (
          <form onSubmit={handleSquareOff} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="sq-qty">Sell Quantity (Max {Number(holding.quantity)})</Label>
                  <button
                    type="button"
                    onClick={() => setQuantity(holding.quantity)}
                    className="text-[11px] font-medium text-primary hover:underline"
                  >
                    100% Max
                  </button>
                </div>
                <Input
                  id="sq-qty"
                  type="number"
                  step="any"
                  min="0.000001"
                  max={holding.quantity}
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sq-price">Exit Price ({holding.currency})</Label>
                <div className="flex gap-1.5">
                  <Input
                    id="sq-price"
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
                    onClick={handleFetchLtp}
                    disabled={fetchingLtp}
                    title="Fetch live Yahoo Finance LTP"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${fetchingLtp ? "animate-spin" : ""}`} />
                  </Button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="sq-charges">Brokerage &amp; Charges</Label>
                <Input
                  id="sq-charges"
                  type="number"
                  step="any"
                  min="0"
                  value={charges}
                  onChange={(e) => setCharges(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sq-date">Exit Date</Label>
                <Input
                  id="sq-date"
                  type="datetime-local"
                  value={transactionDate}
                  onChange={(e) => setTransactionDate(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sq-notes">Exit Notes</Label>
              <Input
                id="sq-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>

            <div className="rounded-md border border-border bg-muted/40 p-3 text-xs">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Net Sale Proceeds:</span>
                <span className="font-mono font-medium">
                  {formatMoneyUi(preview.netProceeds, holding.currency)}
                </span>
              </div>
              <div className="mt-1 flex justify-between font-semibold">
                <span>Estimated Realized P&amp;L:</span>
                <PnlText value={preview.estPnl} currency={holding.currency} />
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="destructive" disabled={submitting}>
                {submitting ? "Squaring Off..." : "Confirm Square Off"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
