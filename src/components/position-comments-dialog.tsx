"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, MessageSquarePlus, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/components/auth-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input, Label, Textarea } from "@/components/ui/input";
import { formatDateTimeUi, formatMoneyUi } from "@/lib/format-ui";

interface PositionCommentItem {
  id: string;
  comment: string;
  suggestedTarget: string | null;
  suggestedStopLoss: string | null;
  appliedAt: string | null;
  appliedBy: { id: string; username: string; fullName: string } | null;
  author: { id: string; username: string; fullName: string };
  createdAt: string;
}

interface PositionDetail {
  holdingId: string;
  userId: string;
  ownerName: string;
  ownerUsername: string;
  symbol: string;
  yahooSymbol: string;
  exchange: string;
  currency: "INR" | "USD";
  quantity: string;
  averageCostPrice: string;
  currentLtp: string;
  targetPrice: string | null;
  stopLossPrice: string | null;
  rationale: string | null;
}

export function PositionCommentsDialog({
  holdingId,
  open,
  onOpenChange,
  onUpdated,
}: {
  holdingId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpdated?: () => Promise<void> | void;
}) {
  const { user, hasPermission } = useAuth();
  const canComment = hasPermission("positions:comment");

  const [loading, setLoading] = useState(false);
  const [holding, setHolding] = useState<PositionDetail | null>(null);
  const [comments, setComments] = useState<PositionCommentItem[]>([]);

  // Comment form
  const [commentText, setCommentText] = useState("");
  const [suggestedTarget, setSuggestedTarget] = useState("");
  const [suggestedStopLoss, setSuggestedStopLoss] = useState("");
  const [postingComment, setPostingComment] = useState(false);

  // Direct Target/SL revision form (owner or Global Editor / Super Admin)
  const [editTarget, setEditTarget] = useState("");
  const [editSl, setEditSl] = useState("");
  const [savingTargets, setSavingTargets] = useState(false);

  const loadComments = useCallback(async () => {
    if (!holdingId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/positions/${holdingId}/comments`, {
        cache: "no-store",
        credentials: "include",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Failed to load position comments");
      setHolding(json.holding);
      setComments(json.comments ?? []);
      setEditTarget(json.holding?.targetPrice ?? "");
      setEditSl(json.holding?.stopLossPrice ?? "");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load position notes");
    } finally {
      setLoading(false);
    }
  }, [holdingId]);

  useEffect(() => {
    if (open && holdingId) {
      loadComments();
    }
  }, [open, holdingId, loadComments]);

  const canModifyTargets = Boolean(
    holding &&
      user &&
      (hasPermission("transactions:create_any") ||
        (holding.userId === user.id && hasPermission("transactions:create_own")))
  );

  async function handlePostComment(e: React.FormEvent) {
    e.preventDefault();
    if (!holdingId) return;
    setPostingComment(true);
    try {
      const res = await fetch(`/api/positions/${holdingId}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          comment: commentText,
          suggestedTarget: suggestedTarget.trim() || undefined,
          suggestedStopLoss: suggestedStopLoss.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Failed to post comment");
      toast.success("Comment posted on open position");
      setCommentText("");
      setSuggestedTarget("");
      setSuggestedStopLoss("");
      await loadComments();
      if (onUpdated) await onUpdated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to post comment");
    } finally {
      setPostingComment(false);
    }
  }

  async function handleApplyTargets(
    targetPrice: string,
    stopLossPrice: string,
    reason?: string,
    commentId?: string
  ) {
    if (!holdingId) return;
    setSavingTargets(true);
    try {
      const res = await fetch(`/api/positions/${holdingId}/targets`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ targetPrice, stopLossPrice, reason, commentId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Failed to update Target / Stop Loss");
      toast.success("Target & Stop Loss revised");
      await loadComments();
      if (onUpdated) await onUpdated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Target/SL revision failed");
    } finally {
      setSavingTargets(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {holding ? `${holding.symbol} (${holding.exchange}) — Position Review & SL Notes` : "Position Review"}
          </DialogTitle>
          <DialogDescription>
            {holding
              ? `Owner: ${holding.ownerName} (@${holding.ownerUsername}) • Qty: ${Number(
                  holding.quantity
                )} • Avg Cost: ${formatMoneyUi(
                  holding.averageCostPrice,
                  holding.currency
                )} • Live LTP: ${formatMoneyUi(holding.currentLtp, holding.currency)}`
              : "Loading position details..."}
          </DialogDescription>
        </DialogHeader>

        {loading || !holding ? (
          <div className="py-6 text-center text-xs text-muted-foreground">Loading...</div>
        ) : (
          <div className="space-y-4">
            {/* Initial Buy Thesis + Active Target/SL */}
            <div className="rounded-md border border-border bg-muted/30 p-3 text-xs">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div>
                  <span className="text-muted-foreground">Active Target:</span>
                  <div className="font-mono font-semibold text-profit">
                    {holding.targetPrice
                      ? formatMoneyUi(holding.targetPrice, holding.currency)
                      : "Not set"}
                  </div>
                </div>
                <div>
                  <span className="text-muted-foreground">Active Stop Loss:</span>
                  <div className="font-mono font-semibold text-loss">
                    {holding.stopLossPrice
                      ? formatMoneyUi(holding.stopLossPrice, holding.currency)
                      : "Not set"}
                  </div>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <span className="text-muted-foreground">Live LTP:</span>
                  <div className="font-mono font-semibold">
                    {formatMoneyUi(holding.currentLtp, holding.currency)}
                  </div>
                </div>
              </div>
              {holding.rationale && (
                <div className="mt-2 border-t border-border/60 pt-2">
                  <span className="font-semibold text-muted-foreground">Buy Reason / Thesis: </span>
                  <span>{holding.rationale}</span>
                </div>
              )}
            </div>

            {/* Direct Revision Form (Owner / Global Editor / Super Admin) */}
            {canModifyTargets && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleApplyTargets(editTarget, editSl, "Direct position Target/SL revision");
                }}
                className="rounded-md border border-border p-3"
              >
                <div className="mb-2 text-xs font-semibold">Revise Position Target &amp; Stop Loss</div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div className="space-y-1">
                    <Label htmlFor="rev-target">Target ({holding.currency})</Label>
                    <Input
                      id="rev-target"
                      type="number"
                      step="any"
                      min="0.000001"
                      value={editTarget}
                      onChange={(e) => setEditTarget(e.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="rev-sl">Stop Loss ({holding.currency})</Label>
                    <Input
                      id="rev-sl"
                      type="number"
                      step="any"
                      min="0.000001"
                      value={editSl}
                      onChange={(e) => setEditSl(e.target.value)}
                      required
                    />
                  </div>
                  <div className="flex items-end">
                    <Button type="submit" size="sm" className="w-full" disabled={savingTargets}>
                      {savingTargets ? "Saving..." : "Update Target / SL"}
                    </Button>
                  </div>
                </div>
              </form>
            )}

            {/* Add Comment / Suggest SL Revision */}
            {canComment && (
              <form onSubmit={handlePostComment} className="space-y-2.5 rounded-md border border-border p-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <MessageSquarePlus className="h-3.5 w-3.5 text-primary" />
                  Comment / Suggest SL or Target Revision
                </div>
                <Textarea
                  placeholder="Share analysis or suggest revising stop loss / target..."
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  minLength={2}
                  required
                />
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label htmlFor="sug-target">Suggested Target (Optional)</Label>
                    <Input
                      id="sug-target"
                      type="number"
                      step="any"
                      min="0.000001"
                      placeholder={holding.targetPrice ?? "Optional"}
                      value={suggestedTarget}
                      onChange={(e) => setSuggestedTarget(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="sug-sl">Suggested Stop Loss (Optional)</Label>
                    <Input
                      id="sug-sl"
                      type="number"
                      step="any"
                      min="0.000001"
                      placeholder={holding.stopLossPrice ?? "Optional"}
                      value={suggestedStopLoss}
                      onChange={(e) => setSuggestedStopLoss(e.target.value)}
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <Button type="submit" size="sm" disabled={postingComment}>
                    {postingComment ? "Posting..." : "Post Comment"}
                  </Button>
                </div>
              </form>
            )}

            {/* Comment Thread */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-muted-foreground">
                Position Discussion ({comments.length})
              </div>
              {comments.length === 0 ? (
                <div className="rounded-md border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                  No comments yet. Members can suggest Target or Stop Loss revisions here.
                </div>
              ) : (
                <div className="space-y-2">
                  {comments.map((c) => {
                    const hasSuggestion = Boolean(c.suggestedTarget || c.suggestedStopLoss);
                    return (
                      <div key={c.id} className="rounded-md border border-border/80 bg-card p-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="font-semibold">{c.author.fullName}</span>{" "}
                            <span className="font-mono text-[10px] text-muted-foreground">
                              @{c.author.username}
                            </span>
                          </div>
                          <span className="text-[10px] text-muted-foreground">
                            {formatDateTimeUi(c.createdAt)}
                          </span>
                        </div>
                        <p className="mt-1.5 text-foreground">{c.comment}</p>
                        {hasSuggestion && (
                          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded bg-muted/40 px-2.5 py-1.5">
                            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                              <ShieldAlert className="h-3.5 w-3.5 text-amber-500" />
                              {c.suggestedTarget && (
                                <span>
                                  Suggested Target:{" "}
                                  <strong className="text-profit">
                                    {formatMoneyUi(c.suggestedTarget, holding.currency)}
                                  </strong>
                                </span>
                              )}
                              {c.suggestedStopLoss && (
                                <span>
                                  Suggested SL:{" "}
                                  <strong className="text-loss">
                                    {formatMoneyUi(c.suggestedStopLoss, holding.currency)}
                                  </strong>
                                </span>
                              )}
                            </div>
                            {c.appliedAt ? (
                              <Badge variant="profit" className="gap-1 text-[10px]">
                                <CheckCircle2 className="h-3 w-3" /> Applied
                              </Badge>
                            ) : (
                              canModifyTargets && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={savingTargets}
                                  onClick={() =>
                                    handleApplyTargets(
                                      c.suggestedTarget ?? holding.targetPrice ?? holding.currentLtp,
                                      c.suggestedStopLoss ?? holding.stopLossPrice ?? holding.averageCostPrice,
                                      `Applied suggestion from @${c.author.username}`,
                                      c.id
                                    )
                                  }
                                >
                                  Apply Suggestion
                                </Button>
                              )
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
