"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Edit3, Save } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { CurrencyBadge } from "@/components/pnl-display";
import { formatDateTimeUi, formatMoneyUi } from "@/lib/format-ui";

interface TrackedQuoteItem {
  stockId: string;
  symbol: string;
  yahooSymbol: string;
  name: string;
  market: "INDIA" | "US";
  currency: "INR" | "USD";
  exchange: string;
  currentLtp: string | null;
  source: string | null;
  isStale: boolean;
  fetchedAt: string | null;
}

export function ManualLtpDialog({
  open,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: () => Promise<void> | void;
}) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [quotes, setQuotes] = useState<TrackedQuoteItem[]>([]);
  const [inputs, setInputs] = useState<Record<string, string>>({});

  const loadQuotes = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/market-data/quotes", {
        cache: "no-store",
        credentials: "include",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Failed to load tracked stocks");
      const list: TrackedQuoteItem[] = json.quotes ?? [];
      setQuotes(list);
      const initial: Record<string, string> = {};
      for (const q of list) {
        initial[q.stockId] = q.currentLtp ?? "";
      }
      setInputs(initial);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load stocks");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      loadQuotes();
    }
  }, [open, loadQuotes]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const entries = quotes
      .map((q) => ({
        stockId: q.stockId,
        price: (inputs[q.stockId] ?? "").trim(),
      }))
      .filter((entry) => entry.price !== "" && Number(entry.price) > 0);

    if (entries.length === 0) {
      toast.error("Enter at least one valid positive LTP price");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/market-data/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ entries }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Failed to save manual LTPs");
      toast.success(`Saved manual LTP for ${json.updatedCount} stock(s)`);
      onOpenChange(false);
      if (onSaved) await onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save manual LTPs");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[86vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Edit3 className="h-4 w-4 text-primary" />
            Manual LTP Backup Entry
          </DialogTitle>
          <DialogDescription>
            Enter or override Last Traded Prices (LTP) manually for any held or watchlisted stock.
            All manual LTP updates are audited and immediately recalculate unrealized P&amp;L.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="py-8 text-center text-xs text-muted-foreground">
            Loading tracked stocks...
          </div>
        ) : quotes.length === 0 ? (
          <div className="rounded-md border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
            No active holdings or watchlist stocks found yet.
          </div>
        ) : (
          <form onSubmit={handleSave} className="space-y-4">
            <div className="rounded-md border border-border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Stock</TableHead>
                    <TableHead>Exchange</TableHead>
                    <TableHead className="text-right">Current LTP</TableHead>
                    <TableHead>Source / Updated</TableHead>
                    <TableHead className="text-right">New LTP</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {quotes.map((q) => (
                    <TableRow key={q.stockId}>
                      <TableCell>
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-semibold">{q.symbol}</span>
                          <CurrencyBadge currency={q.currency} />
                        </div>
                        <div className="max-w-[180px] truncate text-[11px] text-muted-foreground">
                          {q.name}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="font-mono text-[10px]">
                          {q.exchange}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums">
                        {q.currentLtp ? formatMoneyUi(q.currentLtp, q.currency) : "—"}
                      </TableCell>
                      <TableCell className="text-[11px] text-muted-foreground">
                        <div>{q.source ?? "None"}</div>
                        <div>{formatDateTimeUi(q.fetchedAt)}</div>
                      </TableCell>
                      <TableCell className="text-right">
                        <Input
                          type="number"
                          step="any"
                          min="0.000001"
                          placeholder={`LTP (${q.currency})`}
                          value={inputs[q.stockId] ?? ""}
                          onChange={(e) =>
                            setInputs((prev) => ({ ...prev, [q.stockId]: e.target.value }))
                          }
                          className="ml-auto h-8 w-32 text-right font-mono"
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                <Save className="h-3.5 w-3.5" />
                {saving ? "Saving LTPs..." : "Save Manual LTPs"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
