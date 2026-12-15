import { prisma } from "@/lib/db";
import { d, roundPrice, toFixedStr, toStorageStr, ZERO } from "@/lib/decimal";
import { recordAuditLog } from "@/lib/audit";
import { RequestMeta } from "@/lib/auth";
import { ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import {
  assertAnyPermission,
  assertCanTradeForUser,
  assertPermission,
  AuthUser,
  hasPermission,
  PERMISSIONS,
} from "@/lib/rbac";
import { computeHoldingMetrics } from "./portfolio";

export async function listOpenPositionsForCollaboration(actor: AuthUser) {
  assertAnyPermission(actor, [
    PERMISSIONS.POSITIONS_VIEW_OPEN,
    PERMISSIONS.PORTFOLIO_VIEW_ALL,
    PERMISSIONS.PORTFOLIO_VIEW_OWN,
  ]);

  const holdings = await prisma.holding.findMany({
    where: { quantity: { gt: 0 } },
    orderBy: [{ market: "asc" }, { updatedAt: "desc" }],
    include: {
      user: { select: { id: true, username: true, fullName: true } },
      stock: { include: { exchange: true, marketQuote: true } },
      comments: {
        orderBy: { createdAt: "desc" },
        include: {
          author: { select: { id: true, username: true, fullName: true } },
          appliedBy: { select: { id: true, username: true, fullName: true } },
        },
      },
    },
  });

  return holdings.map((h) => {
    const qty = d(h.quantity);
    const avgCost = d(h.averageCostPrice);
    const totalCostBasis = d(h.totalCostBasis);
    const realizedPnl = d(h.realizedPnl);
    const quote = h.stock.marketQuote;
    const currentLtp = quote ? d(quote.price) : null;

    const metrics = computeHoldingMetrics({
      quantity: qty,
      averageCostPrice: avgCost,
      totalCostBasis,
      realizedPnl,
      currentLtp,
    });

    return {
      holdingId: h.id,
      userId: h.userId,
      ownerName: h.user.fullName,
      ownerUsername: h.user.username,
      stockId: h.stockId,
      symbol: h.stock.symbol,
      yahooSymbol: h.stock.yahooSymbol,
      stockName: h.stock.name,
      exchange: h.stock.exchange.code,
      market: h.market,
      currency: h.currency,
      quantity: qty.toString(),
      averageCostPrice: toFixedStr(avgCost, 2),
      currentLtp: toFixedStr(metrics.effectiveLtp, 2),
      ltpSource: quote ? quote.source : "NO_YAHOO_QUOTE",
      ltpTimestamp: quote ? quote.fetchedAt.toISOString() : null,
      ltpIsStale: quote ? quote.isStale : true,
      investedValue: toFixedStr(metrics.investedValue, 2),
      currentMarketValue: toFixedStr(metrics.currentMarketValue, 2),
      unrealizedPnl: toFixedStr(metrics.unrealizedPnl, 2),
      unrealizedPnlPercent: toFixedStr(metrics.unrealizedPnlPercent, 2),
      targetPrice: h.targetPrice ? toFixedStr(h.targetPrice, 2) : null,
      stopLossPrice: h.stopLossPrice ? toFixedStr(h.stopLossPrice, 2) : null,
      rationale: h.rationale ?? null,
      comments: h.comments.map((c) => ({
        id: c.id,
        comment: c.comment,
        suggestedTarget: c.suggestedTarget ? toFixedStr(c.suggestedTarget, 2) : null,
        suggestedStopLoss: c.suggestedStopLoss ? toFixedStr(c.suggestedStopLoss, 2) : null,
        appliedAt: c.appliedAt ? c.appliedAt.toISOString() : null,
        appliedBy: c.appliedBy,
        author: c.author,
        createdAt: c.createdAt.toISOString(),
      })),
    };
  });
}

export async function listHoldingComments(actor: AuthUser, holdingId: string) {
  assertAnyPermission(actor, [
    PERMISSIONS.POSITIONS_VIEW_OPEN,
    PERMISSIONS.PORTFOLIO_VIEW_ALL,
    PERMISSIONS.PORTFOLIO_VIEW_OWN,
  ]);

  const holding = await prisma.holding.findUnique({
    where: { id: holdingId },
    include: {
      user: { select: { id: true, username: true, fullName: true } },
      stock: { include: { exchange: true, marketQuote: true } },
      comments: {
        orderBy: { createdAt: "desc" },
        include: {
          author: { select: { id: true, username: true, fullName: true } },
          appliedBy: { select: { id: true, username: true, fullName: true } },
        },
      },
    },
  });

  if (!holding) {
    throw new NotFoundError("Position not found");
  }

  return {
    holding: {
      holdingId: holding.id,
      userId: holding.userId,
      ownerName: holding.user.fullName,
      ownerUsername: holding.user.username,
      symbol: holding.stock.symbol,
      yahooSymbol: holding.stock.yahooSymbol,
      exchange: holding.stock.exchange.code,
      currency: holding.currency,
      quantity: holding.quantity.toString(),
      averageCostPrice: toFixedStr(holding.averageCostPrice, 2),
      currentLtp: holding.stock.marketQuote
        ? toFixedStr(holding.stock.marketQuote.price, 2)
        : toFixedStr(holding.averageCostPrice, 2),
      targetPrice: holding.targetPrice ? toFixedStr(holding.targetPrice, 2) : null,
      stopLossPrice: holding.stopLossPrice ? toFixedStr(holding.stopLossPrice, 2) : null,
      rationale: holding.rationale,
    },
    comments: holding.comments.map((c) => ({
      id: c.id,
      comment: c.comment,
      suggestedTarget: c.suggestedTarget ? toFixedStr(c.suggestedTarget, 2) : null,
      suggestedStopLoss: c.suggestedStopLoss ? toFixedStr(c.suggestedStopLoss, 2) : null,
      appliedAt: c.appliedAt ? c.appliedAt.toISOString() : null,
      appliedBy: c.appliedBy,
      author: c.author,
      createdAt: c.createdAt.toISOString(),
    })),
  };
}

export async function addPositionComment(
  actor: AuthUser,
  holdingId: string,
  input: { comment: string; suggestedTarget?: string; suggestedStopLoss?: string },
  meta: RequestMeta
) {
  assertPermission(actor, PERMISSIONS.POSITIONS_COMMENT);

  const holding = await prisma.holding.findUnique({
    where: { id: holdingId },
    include: { stock: true },
  });
  if (!holding) {
    throw new NotFoundError("Holding not found");
  }
  if (d(holding.quantity).lte(ZERO)) {
    throw new ValidationError("Comments can only be posted on active open positions");
  }

  const sugTarget = input.suggestedTarget ? roundPrice(input.suggestedTarget) : null;
  const sugSl = input.suggestedStopLoss ? roundPrice(input.suggestedStopLoss) : null;
  if ((sugTarget && sugTarget.lte(ZERO)) || (sugSl && sugSl.lte(ZERO))) {
    throw new ValidationError("Suggested Target and Stop Loss must be positive");
  }

  return prisma.$transaction(async (tx) => {
    const created = await tx.positionComment.create({
      data: {
        holdingId: holding.id,
        authorId: actor.id,
        comment: input.comment.trim(),
        suggestedTarget: sugTarget ? toStorageStr(sugTarget, 6) : null,
        suggestedStopLoss: sugSl ? toStorageStr(sugSl, 6) : null,
      },
      include: {
        author: { select: { id: true, username: true, fullName: true } },
      },
    });

    await recordAuditLog(tx, {
      actorUserId: actor.id,
      affectedUserId: holding.userId,
      eventType: "POSITION_COMMENT_ADDED",
      entityType: "PositionComment",
      entityId: created.id,
      newValue: {
        holdingId: holding.id,
        stock: holding.stock.yahooSymbol,
        comment: created.comment,
        suggestedTarget: sugTarget ? toStorageStr(sugTarget, 2) : null,
        suggestedStopLoss: sugSl ? toStorageStr(sugSl, 2) : null,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return created;
  });
}

export async function updatePositionTargets(
  actor: AuthUser,
  holdingId: string,
  input: { targetPrice: string; stopLossPrice: string; reason?: string; commentId?: string },
  meta: RequestMeta
) {
  const holding = await prisma.holding.findUnique({
    where: { id: holdingId },
    include: { stock: true },
  });
  if (!holding) {
    throw new NotFoundError("Holding not found");
  }

  // Strictly enforce ownership or Global Editor / Super Admin authority
  if (!hasPermission(actor, PERMISSIONS.TRANSACTIONS_CREATE_ANY)) {
    if (holding.userId !== actor.id) {
      throw new ForbiddenError("You are not authorized to revise Target/Stop Loss for another user's position");
    }
    assertCanTradeForUser(actor, holding.userId);
  }

  const targetDec = roundPrice(input.targetPrice);
  const slDec = roundPrice(input.stopLossPrice);
  if (targetDec.lte(ZERO) || slDec.lte(ZERO)) {
    throw new ValidationError("Target price and Stop Loss price must be positive");
  }

  return prisma.$transaction(async (tx) => {
    const prev = {
      targetPrice: holding.targetPrice?.toString() ?? null,
      stopLossPrice: holding.stopLossPrice?.toString() ?? null,
    };

    const updated = await tx.holding.update({
      where: { id: holding.id },
      data: {
        targetPrice: toStorageStr(targetDec, 6),
        stopLossPrice: toStorageStr(slDec, 6),
      },
    });

    if (input.commentId) {
      await tx.positionComment.updateMany({
        where: { id: input.commentId, holdingId: holding.id },
        data: { appliedAt: new Date(), appliedById: actor.id },
      });
    }

    await recordAuditLog(tx, {
      actorUserId: actor.id,
      affectedUserId: holding.userId,
      eventType: "POSITION_TARGETS_REVISED",
      entityType: "Holding",
      entityId: holding.id,
      previousValue: prev,
      newValue: {
        stock: holding.stock.yahooSymbol,
        targetPrice: toStorageStr(targetDec, 2),
        stopLossPrice: toStorageStr(slDec, 2),
        reason: input.reason ?? null,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return updated;
  });
}
