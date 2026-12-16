"use client";

import React, { useMemo, useState } from "react";
import Decimal from "decimal.js";
import { ClipboardPaste, Download, Plus, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/primitives";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PnlText } from "@/components/pnl-display";

export interface BulkRowState {
  key: string;
  market: "INDIA" | "US";
  exchangeCode: "NSE" | "BSE" | "NYSE" | "NASDAQ";
  symbol: string;
  quantity: string;
  buyPrice: string;
  buyCharges: string;
  buyDate: string;
  sellPrice: string;
  sellCharges: string;
  sellDate: string;
  targetPrice: string;
  stopLossPrice: string;
  notes: string;
}

function makeEmptyRow(market: "INDIA" | "US" = "INDIA"): BulkRowState {
  const today = new Date().toISOString().slice(0, 10);
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    market,
    exchangeCode: market === "INDIA" ? "NSE" : "NASDAQ",
    symbol: "",
    quantity: "",
    buyPrice: "",
    buyCharges: "0",
    buyDate: today,
    sellPrice: "",
    sellCharges: "0",
    sellDate: today,
    targetPrice: "",
    stopLossPrice: "",
    notes: "",
  };
}

function computeRowPnl(row: BulkRowState): { valid: boolean; pnl: string } {
  try {
    if (!row.quantity || !row.buyPrice || !row.sellPrice) return { valid: false, pnl: "0.00" };
    const q = new Decimal(row.quantity);
    const bp = new Decimal(row.buyPrice);
    const bc = new Decimal(row.buyCharges || "0");
    const sp = new Decimal(row.sellPrice);
    const sc = new Decimal(row.sellCharges || "0");
    if (q.lte(0) || bp.lte(0) || sp.lte(0)) return { valid: false, pnl: "0.00" };
    const buyNet = q.times(bp).plus(bc);
    const sellNet = q.times(sp).minus(sc);
    return { valid: true, pnl: sellNet.minus(buyNet).toFixed(2) };
  } catch {
    return { valid: false, pnl: "0.00" };
  }
}

export function BulkHistoricalUpload({
  currentUserId,
  currentUserLabel,
  users,
  canTradeAny,
  onImported,
}: {
  currentUserId: string;
  currentUserLabel: string;
  users: Array<{ id: string; username: string; fullName: string }>;
  canTradeAny: boolean;
  onImported: () => Promise<void> | void;
}) {
  const [ownerId, setOwnerId] = useState(currentUserId);
  const [settlementMode, setSettlementMode] = useState<"ARCHIVE_NO_CASH" | "WALLET_CASH">(
    "ARCHIVE_NO_CASH"
  );
  const [rows, setRows] = useState<BulkRowState[]>(() => [makeEmptyRow("INDIA")]);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [submitting, setSubmitting] = useState(false);

  function updateRow(idx: number, patch: Partial<BulkRowState>) {
    setRows((prev) =>
      prev.map((r, i) => {
        if (i !== idx) return r;
        const next = { ...r, ...patch };
        if (patch.market && patch.market !== r.market && !patch.exchangeCode) {
          next.exchangeCode = patch.market === "INDIA" ? "NSE" : "NASDAQ";
        }
        return next;
      })
    );
  }

  function addRow() {
    setRows((prev) => [...prev, makeEmptyRow(prev[prev.length - 1]?.market ?? "INDIA")]);
  }

  function removeRow(idx: number) {
    setRows((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev));
  }

  function downloadTemplate() {
    const headers = [
      "Market(INDIA/US)",
      "Exchange(NSE/BSE/NYSE/NASDAQ)",
      "Symbol",
      "Qty",
      "BuyPrice",
      "BuyCharges",
      "BuyDate(YYYY-MM-DD)",
      "SellPrice",
      "SellCharges",
      "SellDate(YYYY-MM-DD)",
      "TargetPrice",
      "StopLossPrice",
      "Reason",
    ];
    const sample1 = [
      "INDIA",
      "NSE",
      "RELIANCE",
      "25",
      "1210.00",
      "35",
      "2026-06-10",
      "1340.00",
      "40",
      "2026-08-18",
      "1360.00",
      "1140.00",
      "Q1 earnings momentum swing",
    ];
    const sample2 = [
      "US",
      "NASDAQ",
      "AAPL",
      "10",
      "215.00",
      "2",
      "2026-07-01",
      "242.00",
      "2",
      "2026-09-12",
      "245.00",
      "200.00",
      "Services breakout trade",
    ];
    const csv = [headers.join(","), sample1.join(","), sample2.join(",")].join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "historical-closed-trades-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleParsePaste() {
    const lines = pasteText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (lines.length === 0) {
      toast.error("Paste at least one CSV or Excel row first");
      return;
    }

    const parsed: BulkRowState[] = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const cols = line.includes("\t") ? line.split("\t") : line.split(",");
      if (i === 0 && cols[0]?.toLowerCase().includes("market")) {
        continue; // Skip header row
      }
      if (cols.length < 13) {
        toast.error(
          `Line ${i + 1}: expected 13 columns (Market, Exchange, Symbol, Qty, BuyPrice, BuyCharges, BuyDate, SellPrice, SellCharges, SellDate, Target, StopLoss, Reason)`
        );
        return;
      }
      const rawMarket = cols[0].trim().toUpperCase() === "US" ? "US" : "INDIA";
      const rawEx = cols[1].trim().toUpperCase() as "NSE" | "BSE" | "NYSE" | "NASDAQ";
      const validEx = ["NSE", "BSE", "NYSE", "NASDAQ"].includes(rawEx)
        ? rawEx
        : rawMarket === "INDIA"
        ? "NSE"
        : "NASDAQ";

      parsed.push({
        key: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
        market: rawMarket,
        exchangeCode: validEx,
        symbol: cols[2].trim().toUpperCase(),
        quantity: cols[3].trim(),
        buyPrice: cols[4].trim(),
        buyCharges: cols[5].trim() || "0",
        buyDate: cols[6].trim().slice(0, 10),
        sellPrice: cols[7].trim(),
        sellCharges: cols[8].trim() || "0",
        sellDate: cols[9].trim().slice(0, 10),
        targetPrice: cols[10].trim(),
        stopLossPrice: cols[11].trim(),
        notes: cols.slice(12).join(",").trim(),
      });
    }

    if (parsed.length === 0) {
      toast.error("No data rows parsed");
      return;
    }

    setRows(parsed);
    setPasteOpen(false);
    setPasteText("");
    toast.success(`Loaded ${parsed.length} row(s) into the upload table`);
  }

  const batchSummary = useMemo(() => {
    let inrPnl = new Decimal(0);
    let usdPnl = new Decimal(0);
    for (const r of rows) {
      const res = computeRowPnl(r);
      if (!res.valid) continue;
      if (r.market === "INDIA") inrPnl = inrPnl.plus(res.pnl);
      else usdPnl = usdPnl.plus(res.pnl);
    }
    return { inrPnl: inrPnl.toFixed(2), usdPnl: usdPnl.toFixed(2) };
  }, [rows]);

  async function handleSubmitBatch(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const payload = {
        settlementMode,
        rows: rows.map((r) => ({
          userId: canTradeAny ? ownerId || currentUserId : currentUserId,
          market: r.market,
          exchangeCode: r.exchangeCode,
          symbol: r.symbol.trim().toUpperCase(),
          quantity: r.quantity,
          buyPrice: r.buyPrice,
          buyCharges: r.buyCharges || "0",
          buyDate: new Date(`${r.buyDate}T09:30:00Z`).toISOString(),
          sellPrice: r.sellPrice,
          sellCharges: r.sellCharges || "0",
          sellDate: new Date(`${r.sellDate}T15:00:00Z`).toISOString(),
          targetPrice: r.targetPrice,
          stopLossPrice: r.stopLossPrice,
          notes: r.notes.trim(),
        })),
      };

      const res = await fetch("/api/transactions/bulk-historical", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Bulk upload failed");

      toast.success(
        `Imported ${json.importedCount} historical squared-off position(s) atomically`
      );
      setRows([makeEmptyRow("INDIA")]);
      await onImported();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Bulk import failed");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-wrap flex-row items-start justify-between gap-3">
        <div>
          <CardTitle>Mass Upload Historical Squared-Off Positions</CardTitle>
          <CardDescription>
            Enter closed round-trip trades directly in the table or paste rows from Excel/CSV. All rows post atomically.
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="outline" onClick={downloadTemplate}>
            <Download className="h-3.5 w-3.5" /> CSV Template
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setPasteOpen((p) => !p)}
          >
            <ClipboardPaste className="h-3.5 w-3.5" /> Paste Excel / CSV
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={addRow}>
            <Plus className="h-3.5 w-3.5" /> Add Row
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {pasteOpen && (
          <div className="space-y-2 rounded-md border border-border bg-muted/30 p-3">
            <Label htmlFor="bulk-paste">
              Paste 13-column CSV or Tab-Separated rows (Market, Exchange, Symbol, Qty, BuyPrice, BuyCharges, BuyDate, SellPrice, SellCharges, SellDate, Target, StopLoss, Reason)
            </Label>
            <Textarea
              id="bulk-paste"
              rows={4}
              placeholder="INDIA,NSE,RELIANCE,25,1210,35,2026-06-10,1340,40,2026-08-18,1360,1140,Q1 earnings swing"
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
            />
            <div className="flex justify-end gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => setPasteOpen(false)}>
                Cancel
              </Button>
              <Button type="button" size="sm" onClick={handleParsePaste}>
                Parse into Table
              </Button>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmitBatch} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Portfolio Owner (for all rows in batch)</Label>
              {canTradeAny ? (
                <Select value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.fullName} (@{u.username})
                    </option>
                  ))}
                </Select>
              ) : (
                <Input value={currentUserLabel} disabled />
              )}
            </div>
            <div className="space-y-1.5">
              <Label>Cash Accounting Mode</Label>
              <Select
                value={settlementMode}
                onChange={(e) =>
                  setSettlementMode(e.target.value as "ARCHIVE_NO_CASH" | "WALLET_CASH")
                }
              >
                <option value="ARCHIVE_NO_CASH">
                  Historical Archive (Record Buy/Sell + Realized P&amp;L without changing current cash)
                </option>
                <option value="WALLET_CASH">
                  Standard Wallet Cash (Debit Buy Cost &amp; Credit Sell Proceeds in Wallet)
                </option>
              </Select>
            </div>
          </div>

          <div className="overflow-x-auto rounded-md border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>#</TableHead>
                  <TableHead>Market</TableHead>
                  <TableHead>Exch</TableHead>
                  <TableHead>Symbol *</TableHead>
                  <TableHead>Qty *</TableHead>
                  <TableHead>Buy Price *</TableHead>
                  <TableHead>Buy Chg</TableHead>
                  <TableHead>Buy Date *</TableHead>
                  <TableHead>Sell Price *</TableHead>
                  <TableHead>Sell Chg</TableHead>
                  <TableHead>Sell Date *</TableHead>
                  <TableHead>Target *</TableHead>
                  <TableHead>SL *</TableHead>
                  <TableHead>Reason *</TableHead>
                  <TableHead className="text-right">Est. P&amp;L</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row, idx) => {
                  const pnl = computeRowPnl(row);
                  const currency = row.market === "INDIA" ? "INR" : "USD";
                  return (
                    <TableRow key={row.key}>
                      <TableCell className="font-mono text-[11px] text-muted-foreground">
                        {idx + 1}
                      </TableCell>
                      <TableCell>
                        <Select
                          value={row.market}
                          onChange={(e) =>
                            updateRow(idx, { market: e.target.value as "INDIA" | "US" })
                          }
                          className="h-8 w-24 px-2 text-xs"
                        >
                          <option value="INDIA">INDIA</option>
                          <option value="US">US</option>
                        </Select>
                      </TableCell>
                      <TableCell>
                        <Select
                          value={row.exchangeCode}
                          onChange={(e) =>
                            updateRow(idx, {
                              exchangeCode: e.target.value as "NSE" | "BSE" | "NYSE" | "NASDAQ",
                            })
                          }
                          className="h-8 w-24 px-2 text-xs"
                        >
                          {row.market === "INDIA" ? (
                            <>
                              <option value="NSE">NSE</option>
                              <option value="BSE">BSE</option>
                            </>
                          ) : (
                            <>
                              <option value="NASDAQ">NASDAQ</option>
                              <option value="NYSE">NYSE</option>
                            </>
                          )}
                        </Select>
                      </TableCell>
                      <TableCell>
                        <Input
                          value={row.symbol}
                          onChange={(e) => updateRow(idx, { symbol: e.target.value.toUpperCase() })}
                          placeholder="INFY"
                          className="h-8 w-24 font-mono"
                          required
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          step="any"
                          min="0.000001"
                          value={row.quantity}
                          onChange={(e) => updateRow(idx, { quantity: e.target.value })}
                          className="h-8 w-20 font-mono"
                          required
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          step="any"
                          min="0.000001"
                          value={row.buyPrice}
                          onChange={(e) => updateRow(idx, { buyPrice: e.target.value })}
                          className="h-8 w-24 font-mono"
                          required
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          step="any"
                          min="0"
                          value={row.buyCharges}
                          onChange={(e) => updateRow(idx, { buyCharges: e.target.value })}
                          className="h-8 w-20 font-mono"
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="date"
                          value={row.buyDate}
                          onChange={(e) => updateRow(idx, { buyDate: e.target.value })}
                          className="h-8 w-32"
                          required
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          step="any"
                          min="0.000001"
                          value={row.sellPrice}
                          onChange={(e) => updateRow(idx, { sellPrice: e.target.value })}
                          className="h-8 w-24 font-mono"
                          required
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          step="any"
                          min="0"
                          value={row.sellCharges}
                          onChange={(e) => updateRow(idx, { sellCharges: e.target.value })}
                          className="h-8 w-20 font-mono"
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="date"
                          value={row.sellDate}
                          onChange={(e) => updateRow(idx, { sellDate: e.target.value })}
                          className="h-8 w-32"
                          required
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          step="any"
                          min="0.000001"
                          value={row.targetPrice}
                          onChange={(e) => updateRow(idx, { targetPrice: e.target.value })}
                          className="h-8 w-24 font-mono"
                          required
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          step="any"
                          min="0.000001"
                          value={row.stopLossPrice}
                          onChange={(e) => updateRow(idx, { stopLossPrice: e.target.value })}
                          className="h-8 w-24 font-mono"
                          required
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          value={row.notes}
                          onChange={(e) => updateRow(idx, { notes: e.target.value })}
                          minLength={3}
                          placeholder="Buy thesis..."
                          className="h-8 w-40"
                          required
                        />
                      </TableCell>
                      <TableCell className="text-right">
                        {pnl.valid ? (
                          <PnlText value={pnl.pnl} currency={currency} />
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          disabled={rows.length <= 1}
                          onClick={() => removeRow(idx)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-destructive" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-muted/30 px-4 py-3 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <span>
                Batch Rows: <strong>{rows.length}</strong>
              </span>
              <span>
                India Net Realized P&amp;L: <PnlText value={batchSummary.inrPnl} currency="INR" />
              </span>
              <span>
                US Net Realized P&amp;L: <PnlText value={batchSummary.usdPnl} currency="USD" />
              </span>
            </div>
            <Button type="submit" disabled={submitting}>
              <Upload className="h-3.5 w-3.5" />
              {submitting ? "Importing Batch..." : `Import ${rows.length} Closed Trade(s)`}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
