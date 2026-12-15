import { ExchangeCode, Market } from "@prisma/client";
import { prisma } from "@/lib/db";
import { roundPrice, toFixedStr, toStorageStr, ZERO } from "@/lib/decimal";
import { recordAuditLog } from "@/lib/audit";
import { RequestMeta } from "@/lib/auth";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { assertPermission, AuthUser, PERMISSIONS } from "@/lib/rbac";
import { resolveOrCreateStock } from "./transactions";
import { syncSingleStockQuote } from "./market-data";

export async function listGlobalWatchlist(actor: AuthUser) {
  assertPermission(actor, PERMISSIONS.WATCHLIST_VIEW);

  const items = await prisma.watchlistItem.findMany({
    orderBy: [{ createdAt: "desc" }],
    include: {
      addedBy: { select: { id: true, username: true, fullName: true } },
      stock: {
        include: {
          exchange: true,
          marketQuote: true,
        },
      },
    },
  });

  return items.map((item) => {
    const q = item.stock.marketQuote;
    return {
      id: item.id,
      stockId: item.stockId,
      symbol: item.stock.symbol,
      yahooSymbol: item.stock.yahooSymbol,
      stockName: item.stock.name,
      market: item.stock.market,
      currency: item.stock.currency,
      exchange: item.stock.exchange.code,
      targetPrice: toFixedStr(item.targetPrice, 2),
      stopLossPrice: toFixedStr(item.stopLossPrice, 2),
      comment: item.comment,
      currentLtp: q ? toFixedStr(q.price, 2) : null,
      previousClose: q?.previousClose ? toFixedStr(q.previousClose, 2) : null,
      ltpSource: q ? q.source : null,
      ltpTimestamp: q ? q.fetchedAt.toISOString() : null,
      ltpIsStale: q ? q.isStale : true,
      addedBy: item.addedBy,
      createdAt: item.createdAt.toISOString(),
      updatedAt: item.updatedAt.toISOString(),
    };
  });
}

export interface AddWatchlistInput {
  market: Market;
  exchangeCode: ExchangeCode;
  symbol: string;
  stockName?: string;
  targetPrice: string;
  stopLossPrice: string;
  comment: string;
}

export async function addToGlobalWatchlist(
  actor: AuthUser,
  input: AddWatchlistInput,
  meta: RequestMeta
) {
  assertPermission(actor, PERMISSIONS.WATCHLIST_MANAGE);

  const targetDec = roundPrice(input.targetPrice);
  const slDec = roundPrice(input.stopLossPrice);
  if (targetDec.lte(ZERO) || slDec.lte(ZERO)) {
    throw new ValidationError("Target price and Stop Loss price must be greater than zero");
  }
  if (!input.comment || input.comment.trim().length < 3) {
    throw new ValidationError("Comment / reason to watch or buy is required");
  }

  const item = await prisma.$transaction(async (tx) => {
    const stock = await resolveOrCreateStock(tx, {
      symbol: input.symbol,
      stockName: input.stockName,
      market: input.market,
      exchangeCode: input.exchangeCode,
    });

    const existing = await tx.watchlistItem.findUnique({ where: { stockId: stock.id } });
    if (existing) {
      throw new ConflictError(`${stock.yahooSymbol} is already on the global watchlist`);
    }

    const created = await tx.watchlistItem.create({
      data: {
        stockId: stock.id,
        addedById: actor.id,
        targetPrice: toStorageStr(targetDec, 6),
        stopLossPrice: toStorageStr(slDec, 6),
        comment: input.comment.trim(),
      },
      include: {
        stock: { include: { exchange: true } },
        addedBy: { select: { id: true, username: true, fullName: true } },
      },
    });

    await recordAuditLog(tx, {
      actorUserId: actor.id,
      eventType: "WATCHLIST_STOCK_ADDED",
      entityType: "WatchlistItem",
      entityId: created.id,
      newValue: {
        symbol: created.stock.yahooSymbol,
        targetPrice: toStorageStr(targetDec, 2),
        stopLossPrice: toStorageStr(slDec, 2),
        comment: created.comment,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return created;
  });

  // Immediately sync live Yahoo Finance quote for the added stock
  await syncSingleStockQuote(item.stockId, item.stock.yahooSymbol).catch(() => null);

  return item;
}

export async function removeFromGlobalWatchlist(
  actor: AuthUser,
  watchlistItemId: string,
  meta: RequestMeta
) {
  assertPermission(actor, PERMISSIONS.WATCHLIST_MANAGE);

  const existing = await prisma.watchlistItem.findUnique({
    where: { id: watchlistItemId },
    include: { stock: true },
  });
  if (!existing) {
    throw new NotFoundError("Watchlist entry not found");
  }

  await prisma.$transaction(async (tx) => {
    await tx.watchlistItem.delete({ where: { id: watchlistItemId } });
    await recordAuditLog(tx, {
      actorUserId: actor.id,
      eventType: "WATCHLIST_STOCK_REMOVED",
      entityType: "WatchlistItem",
      entityId: watchlistItemId,
      previousValue: {
        symbol: existing.stock.yahooSymbol,
        targetPrice: existing.targetPrice.toString(),
        stopLossPrice: existing.stopLossPrice.toString(),
        comment: existing.comment,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
  });
}
