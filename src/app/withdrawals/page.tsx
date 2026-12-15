"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/components/auth-context";
import { TerminalShell } from "@/components/terminal-shell";
import { CurrencyBadge } from "@/components/pnl-display";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label, Textarea } from "@/components/ui/input";
import { Select, Skeleton } from "@/components/ui/primitives";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDateTimeUi, formatMoneyUi } from "@/lib/format-ui";

interface WithdrawalItem {
  id: string;
  requestRef: string;
  amount: string;
  currency: "INR" | "USD";
  reason: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  reviewNotes: string | null;
  reviewedAt: string | null;
  createdAt: string;
  user: { id: string; username: string; fullName: string };
  reviewedBy: { username: string; fullName: string } | null;
  wallet: { cashBalance: string; currency: "INR" | "USD" };
}

export default function WithdrawalsPage() {
  const { user, hasPermission } = useAuth();
  const canApprove = hasPermission("withdrawals:approve");

  const [statusFilter, setStatusFilter] = useState("ALL");
  const [items, setItems] = useState<WithdrawalItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [reviewItem, setReviewItem] = useState<WithdrawalItem | null>(null);
  const [decision, setDecision] = useState<"APPROVED" | "REJECTED">("APPROVED");
  const [reviewNotes, setReviewNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadWithdrawals = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const qs = statusFilter !== "ALL" ? `?status=${statusFilter}` : "";
      const res = await fetch(`/api/withdrawals${qs}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Failed to load withdrawals");
      setItems(json.withdrawals ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load withdrawals");
    } finally {
      setLoading(false);
    }
  }, [user, statusFilter]);

  useEffect(() => {
    if (user) loadWithdrawals();
  }, [user, loadWithdrawals]);

  async function handleReview(e: React.FormEvent) {
    e.preventDefault();
    if (!reviewItem) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/withdrawals/${reviewItem.id}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, reviewNotes }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Failed to process review");
      toast.success(
        `Withdrawal ${reviewItem.requestRef} ${decision === "APPROVED" ? "approved & deducted" : "rejected"}`
      );
      setReviewItem(null);
      setReviewNotes("");
      await loadWithdrawals();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Review failed");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <TerminalShell
      title="Withdrawal Management"
      subtitle="Pending, approved, and rejected withdrawal requests. Only Super Admin can approve or reject."
      actions={
        <Select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="w-40"
        >
          <option value="ALL">All Statuses</option>
          <option value="PENDING">Pending Only</option>
          <option value="APPROVED">Approved Only</option>
          <option value="REJECTED">Rejected Only</option>
        </Select>
      }
    >
      {loading ? (
        <Skeleton className="h-80 w-full" />
      ) : items.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="p-8 text-center text-xs text-muted-foreground">
            No withdrawal requests found for this status filter.
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Request Ref</TableHead>
                  <TableHead>Requested</TableHead>
                  <TableHead>User</TableHead>
                  <TableHead>Wallet</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="text-right">Current Balance</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Reviewed By</TableHead>
                  {canApprove && <TableHead className="text-right">Action</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((w) => (
                  <TableRow key={w.id}>
                    <TableCell className="font-mono text-[11px]">{w.requestRef}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {formatDateTimeUi(w.createdAt)}
                    </TableCell>
                    <TableCell>
                      <div className="text-xs font-medium">{w.user.fullName}</div>
                      <div className="font-mono text-[10px] text-muted-foreground">
                        @{w.user.username}
                      </div>
                    </TableCell>
                    <TableCell>
                      <CurrencyBadge currency={w.currency} />
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums font-semibold">
                      {formatMoneyUi(w.amount, w.currency)}
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums">
                      {formatMoneyUi(w.wallet.cashBalance, w.currency)}
                    </TableCell>
                    <TableCell className="max-w-xs truncate text-xs">{w.reason}</TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          w.status === "APPROVED"
                            ? "profit"
                            : w.status === "REJECTED"
                            ? "destructive"
                            : "secondary"
                        }
                      >
                        {w.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {w.reviewedBy ? `${w.reviewedBy.fullName}` : "—"}
                    </TableCell>
                    {canApprove && (
                      <TableCell className="text-right">
                        {w.status === "PENDING" ? (
                          <div className="inline-flex items-center gap-1">
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => {
                                setReviewItem(w);
                                setDecision("APPROVED");
                                setReviewNotes("");
                              }}
                            >
                              <Check className="h-3.5 w-3.5" /> Approve
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setReviewItem(w);
                                setDecision("REJECTED");
                                setReviewNotes("");
                              }}
                            >
                              <X className="h-3.5 w-3.5 text-destructive" /> Reject
                            </Button>
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">Processed</span>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      <Dialog open={Boolean(reviewItem)} onOpenChange={(o) => !o && setReviewItem(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {decision === "APPROVED" ? "Approve Withdrawal" : "Reject Withdrawal"} —{" "}
              {reviewItem?.requestRef}
            </DialogTitle>
            <DialogDescription>
              {decision === "APPROVED"
                ? `Approving will atomically deduct ${
                    reviewItem ? formatMoneyUi(reviewItem.amount, reviewItem.currency) : ""
                  } from ${reviewItem?.user.fullName}'s ${reviewItem?.currency} wallet.`
                : "Rejecting leaves the wallet cash balance untouched and records the decision in the audit log."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleReview} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="rev-notes">Review Notes</Label>
              <Textarea
                id="rev-notes"
                placeholder="Optional payout reference or rejection reason..."
                value={reviewNotes}
                onChange={(e) => setReviewNotes(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setReviewItem(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant={decision === "REJECTED" ? "destructive" : "default"}
                disabled={submitting}
              >
                {submitting
                  ? "Processing..."
                  : decision === "APPROVED"
                  ? "Confirm Approval & Deduct"
                  : "Confirm Rejection"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </TerminalShell>
  );
}
