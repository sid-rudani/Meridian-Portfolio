"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Eye, Search } from "lucide-react";
import { toast } from "sonner";
import { TerminalShell } from "@/components/terminal-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, Skeleton } from "@/components/ui/primitives";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDateTimeUi } from "@/lib/format-ui";

interface AuditLogItem {
  id: string;
  eventType: string;
  entityType: string;
  entityId: string | null;
  ipAddress: string | null;
  previousValue: unknown;
  newValue: unknown;
  metadata: unknown;
  createdAt: string;
  actorUser: { id: string; username: string; fullName: string } | null;
  affectedUser: { id: string; username: string; fullName: string } | null;
}

const EVENT_TYPES = [
  "ALL",
  "AUTH_LOGIN_SUCCESS",
  "AUTH_LOGIN_FAILED",
  "AUTH_LOGOUT",
  "USER_CREATED",
  "USER_UPDATED",
  "USER_ROLE_CHANGED",
  "USER_DEACTIVATED",
  "USER_REACTIVATED",
  "USER_PASSWORD_RESET",
  "WALLET_DEPOSIT",
  "WITHDRAWAL_REQUESTED",
  "WITHDRAWAL_APPROVED",
  "WITHDRAWAL_REJECTED",
  "WALLET_BALANCE_ADJUSTED",
  "TRANSACTION_BUY_RECORDED",
  "TRANSACTION_SELL_RECORDED",
  "TRANSACTION_CORRECTED",
  "MARKET_DATA_REFRESHED",
  "FX_RATE_UPDATED",
];

export default function AuditLogsPage() {
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [eventType, setEventType] = useState("ALL");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [selectedLog, setSelectedLog] = useState<AuditLogItem | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (eventType !== "ALL") qs.set("eventType", eventType);
      if (dateFrom) qs.set("dateFrom", dateFrom);
      if (dateTo) qs.set("dateTo", dateTo);
      if (search.trim()) qs.set("search", search.trim());

      const res = await fetch(`/api/audit-logs?${qs.toString()}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Failed to load audit logs");
      setLogs(json.logs ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load audit logs");
    } finally {
      setLoading(false);
    }
  }, [eventType, dateFrom, dateTo, search]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  return (
    <TerminalShell
      title="Audit Trail (Append-Only)"
      subtitle="Immutable operational, financial, market-data, and security logs enforced at the PostgreSQL level"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              placeholder="Search user, event, or entity ID..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8"
            />
          </div>
          <Select
            value={eventType}
            onChange={(e) => setEventType(e.target.value)}
            className="w-56"
          >
            {EVENT_TYPES.map((ev) => (
              <option key={ev} value={ev}>
                {ev === "ALL" ? "All Event Types" : ev}
              </option>
            ))}
          </Select>
          <Input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="w-36"
            title="From Date"
          />
          <Input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="w-36"
            title="To Date"
          />
        </div>

        {loading ? (
          <Skeleton className="h-96 w-full" />
        ) : logs.length === 0 ? (
          <Card className="border-dashed">
            <CardContent className="p-8 text-center text-xs text-muted-foreground">
              No audit log records match the active filters.
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Timestamp (UTC / Local)</TableHead>
                    <TableHead>Event Type</TableHead>
                    <TableHead>Acting User</TableHead>
                    <TableHead>Affected User</TableHead>
                    <TableHead>Entity</TableHead>
                    <TableHead>IP Address</TableHead>
                    <TableHead className="text-right">Payload</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {logs.map((l) => (
                    <TableRow key={l.id}>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatDateTimeUi(l.createdAt)}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            l.eventType.includes("FAILED") || l.eventType.includes("REJECTED")
                              ? "destructive"
                              : "secondary"
                          }
                          className="font-mono text-[10px]"
                        >
                          {l.eventType}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs">
                        {l.actorUser ? `${l.actorUser.fullName} (@${l.actorUser.username})` : "System"}
                      </TableCell>
                      <TableCell className="text-xs">
                        {l.affectedUser
                          ? `${l.affectedUser.fullName} (@${l.affectedUser.username})`
                          : "—"}
                      </TableCell>
                      <TableCell className="font-mono text-[11px]">
                        {l.entityType}
                        {l.entityId ? `:${l.entityId.slice(0, 10)}` : ""}
                      </TableCell>
                      <TableCell className="font-mono text-[11px] text-muted-foreground">
                        {l.ipAddress ?? "—"}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => setSelectedLog(l)}
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}
      </div>

      <Dialog open={Boolean(selectedLog)} onOpenChange={(o) => !o && setSelectedLog(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{selectedLog?.eventType}</DialogTitle>
            <DialogDescription>
              Event ID: {selectedLog?.id} • {formatDateTimeUi(selectedLog?.createdAt)}
            </DialogDescription>
          </DialogHeader>
          {selectedLog && (
            <div className="max-h-[60vh] space-y-3 overflow-y-auto text-xs">
              {selectedLog.previousValue !== null && selectedLog.previousValue !== undefined && (
                <div>
                  <div className="mb-1 font-semibold text-muted-foreground">Previous Value</div>
                  <pre className="overflow-x-auto rounded-md border border-border bg-muted/40 p-2.5 font-mono text-[11px]">
                    {JSON.stringify(selectedLog.previousValue, null, 2)}
                  </pre>
                </div>
              )}
              {selectedLog.newValue !== null && selectedLog.newValue !== undefined && (
                <div>
                  <div className="mb-1 font-semibold text-muted-foreground">New Value</div>
                  <pre className="overflow-x-auto rounded-md border border-border bg-muted/40 p-2.5 font-mono text-[11px]">
                    {JSON.stringify(selectedLog.newValue, null, 2)}
                  </pre>
                </div>
              )}
              {selectedLog.metadata !== null && selectedLog.metadata !== undefined && (
                <div>
                  <div className="mb-1 font-semibold text-muted-foreground">Metadata</div>
                  <pre className="overflow-x-auto rounded-md border border-border bg-muted/40 p-2.5 font-mono text-[11px]">
                    {JSON.stringify(selectedLog.metadata, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </TerminalShell>
  );
}
