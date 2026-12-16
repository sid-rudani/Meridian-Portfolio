"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ArrowLeftRight } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { CurrencyBadge, PnlText } from "@/components/pnl-display";
import { formatDateTimeUi, formatMoneyUi } from "@/lib/format-ui";

interface StockTxnItem {
  id: string;
  transactionRef: string;
  type: "BUY" | "SELL";
  status: "POSTED" | "REVERSED";
  currency: "INR" | "USD";
  quantity: string;
  pricePerShare: string;
  charges: string;
  netAmount: string;
  realizedPnl: string | null;
  targetPrice: string | null;
  stopLossPrice: string | null;
  transactionDate: string;
  notes: string | null;
  user: { id: string; username: string; fullName: string };
}

export function StockTransactionsDialog({
  stock,
  open,
  onOpenChange,
}: {
  stock: {
    stockId: string;
    symbol: string;
    exchange: string;
    stockName: string;
    currency: "INR" | "USD";
    userId?: string;
    ownerName?: string;
  } | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [txns, setTxns] = useState<StockTxnItem[]>([]);

  const loadHistory = useCallback(async () => {
    if (!stock) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({ stockId: stock.stockId });
      if (stock.userId) qs.set("userId", stock.userId);
      const res = await fetch(`/api/transactions?${qs.toString()}`, {
        cache: "no-store",
        credentials: "include",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Failed to load stock transactions");
      setTxns(json.transactions ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load transactions");
    } finally {
      setLoading(false);
    }
  }, [stock]);

  useEffect(() => {
    if (open && stock) {
      loadHistory();
    }
  }, [open, stock, loadHistory]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ArrowLeftRight className="h-4 w-4 text-primary" />
            <span>
              {stock ? `${stock.symbol} (${stock.exchange}) — Buy & Sell History` : "Stock History"}
            </span>
            {stock && <CurrencyBadge currency={stock.currency} />}
          </DialogTitle>
          <DialogDescription>
            {stock
              ? `${stock.stockName}${stock.ownerName ? ` • Portfolio: ${stock.ownerName}` : ""}`
              : ""}
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="py-8 text-center text-xs text-muted-foreground">
            Loading buy and sell transactions...
          </div>
        ) : txns.length === 0 ? (
          <div className="rounded-md border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
            No buy or sell transactions found for this stock.
          </div>
        ) : (
          <div className="rounded-md border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Ref</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                  <TableHead className="text-right">Price</TableHead>
                  <TableHead className="text-right">Charges</TableHead>
                  <TableHead className="text-right">Net Total</TableHead>
                  <TableHead className="text-right">Realized P&amp;L</TableHead>
                  <TableHead>Target / SL &amp; Notes</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {txns.map((t) => (
                  <TableRow
                    key={t.id}
                    className={t.status === "REVERSED" ? "opacity-55" : undefined}
                  >
                    <TableCell className="font-mono text-[11px]">{t.transactionRef}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {formatDateTimeUi(t.transactionDate)}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <Badge variant={t.type === "BUY" ? "default" : "secondary"}>
                          {t.type}
                        </Badge>
                        {t.status === "REVERSED" && <Badge variant="destructive">REV</Badge>}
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
                    <TableCell className="max-w-xs text-[11px]">
                      {(t.targetPrice || t.stopLossPrice) && (
                        <div className="font-mono text-[10px]">
                          {t.targetPrice && (
                            <span className="text-profit mr-2">
                              T: {formatMoneyUi(t.targetPrice, t.currency)}
                            </span>
                          )}
                          {t.stopLossPrice && (
                            <span className="text-loss">
                              SL: {formatMoneyUi(t.stopLossPrice, t.currency)}
                            </span>
                          )}
                        </div>
                      )}
                      {t.notes && <div className="text-muted-foreground">{t.notes}</div>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
