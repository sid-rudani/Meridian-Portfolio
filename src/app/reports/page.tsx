"use client";

import React, { useEffect, useState } from "react";
import { Download, FileSpreadsheet } from "lucide-react";
import { useAuth } from "@/components/auth-context";
import { TerminalShell } from "@/components/terminal-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/primitives";

interface ReportSpec {
  type: "individual" | "global" | "indian" | "us" | "consolidated" | "transactions";
  title: string;
  description: string;
  requiresGlobal: boolean;
}

const REPORT_SPECS: ReportSpec[] = [
  {
    type: "individual",
    title: "Individual P&L Report",
    description:
      "Detailed Indian (INR) & US (USD) deposits, withdrawals, cash, realized/unrealized P&L, and consolidated reporting equivalent.",
    requiresGlobal: false,
  },
  {
    type: "global",
    title: "Global Pool User-Wise Report",
    description:
      "Member-by-member breakdown across India and US wallets, holdings valuations, and consolidated INR pool totals.",
    requiresGlobal: true,
  },
  {
    type: "indian",
    title: "Indian Portfolio Report (INR)",
    description:
      "All NSE/BSE holdings with weighted-average cost, current LTP, stale status, invested value, and P&L in INR.",
    requiresGlobal: false,
  },
  {
    type: "us",
    title: "US Portfolio Report (USD)",
    description:
      "All NYSE/NASDAQ holdings with weighted-average cost, current LTP, stale status, invested value, and P&L in USD.",
    requiresGlobal: false,
  },
  {
    type: "consolidated",
    title: "Consolidated Multi-Currency Report",
    description:
      "Side-by-side original INR, original USD, and FX-converted INR reporting totals with explicit FX rate disclosure.",
    requiresGlobal: true,
  },
  {
    type: "transactions",
    title: "Transaction Ledger Report",
    description:
      "Complete audit-ready manual BUY/SELL ledger including brokerage charges, cost basis used, realized P&L, and REVERSED entries.",
    requiresGlobal: false,
  },
];

export default function ReportsPage() {
  const { user, hasPermission } = useAuth();
  const canViewAll = hasPermission("reports:view_all");
  const canExport = hasPermission("reports:export");

  const [users, setUsers] = useState<Array<{ id: string; username: string; fullName: string }>>([]);
  const [selectedUserId, setSelectedUserId] = useState<string>("");

  useEffect(() => {
    if (!user) return;
    setSelectedUserId(user.id);
    if (canViewAll) {
      fetch("/api/users", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : { users: [] }))
        .then((j) => setUsers(j.users ?? []))
        .catch(() => {});
    }
  }, [user, canViewAll]);

  function downloadReport(type: ReportSpec["type"], format: "csv" | "xlsx") {
    const qs = new URLSearchParams({ type, format });
    if (selectedUserId && (!canViewAll || type === "individual" || type === "transactions")) {
      qs.set("userId", selectedUserId);
    }
    window.location.href = `/api/reports/export?${qs.toString()}`;
  }

  return (
    <TerminalShell
      title="Reports & Export Center"
      subtitle="Export reconciled portfolio, P&L, and transaction reports in CSV or Excel (.xlsx)"
      actions={
        canViewAll && users.length > 0 ? (
          <Select
            value={selectedUserId}
            onChange={(e) => setSelectedUserId(e.target.value)}
            className="w-56"
          >
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.fullName} (@{u.username})
              </option>
            ))}
          </Select>
        ) : null
      }
    >
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {REPORT_SPECS.filter((r) => !r.requiresGlobal || canViewAll).map((spec) => (
          <Card key={spec.type} className="flex flex-col justify-between">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FileSpreadsheet className="h-4 w-4 text-primary" />
                {spec.title}
              </CardTitle>
              <CardDescription>{spec.description}</CardDescription>
            </CardHeader>
            <CardContent className="flex items-center gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="flex-1"
                disabled={!canExport}
                onClick={() => downloadReport(spec.type, "csv")}
              >
                <Download className="h-3.5 w-3.5" /> Export CSV
              </Button>
              <Button
                type="button"
                size="sm"
                className="flex-1"
                disabled={!canExport}
                onClick={() => downloadReport(spec.type, "xlsx")}
              >
                <Download className="h-3.5 w-3.5" /> Export Excel
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>
    </TerminalShell>
  );
}
