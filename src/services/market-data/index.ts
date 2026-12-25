import { ExchangeCode, Market } from "@prisma/client";
import { prisma } from "@/lib/db";
import { d, roundPrice, toStorageStr, ZERO } from "@/lib/decimal";
import { recordAuditLog } from "@/lib/audit";
import { RequestMeta } from "@/lib/auth";
import { ValidationError } from "@/lib/errors";
import { assertAnyPermission, assertPermission, AuthUser, PERMISSIONS } from "@/lib/rbac";
import { MarketDataProvider, QuoteResult, SymbolSearchResult } from "./provider";
import { MultiMarketDataProvider } from "./multi-provider";

let activeProvider: MarketDataProvider = new MultiMarketDataProvider();

/** Allows swapping the market data provider (or injecting a mock in tests) */
export function setMarketDataProvider(provider: MarketDataProvider): void {
  activeProvider = provider;
}

export function getMarketDataProvider(): MarketDataProvider {
  return activeProvider;
}

export function buildYahooTicker(symbol: string, exchangeCode: ExchangeCode): string {
  const clean = symbol.trim().toUpperCase();
  if (exchangeCode === ExchangeCode.NSE) {
    return clean.endsWith(".NS") ? clean : `${clean}.NS`;
  }
  if (exchangeCode === ExchangeCode.BSE) {
    return clean.endsWith(".BO") ? clean : `${clean}.BO`;
  }
  return clean.replace(/\.(NS|BO)$/i, "");
}

export interface RefreshPricesResult {
  refreshedCount: number;
  cachedCount: number;
  failedCount: number;
  totalSymbols: number;
  refreshedAt: string;
  provider: string;
  failures: Array<{ symbol: string; error: string }>;
  quotes: Array<{
    stockId: string;
    yahooSymbol: string;
    price: string;
    isStale: boolean;
    fetchedAt: string;
    source: string;
  }>;
}

/** Upsert a single stock's MarketQuote from the active Yahoo Finance provider without throwing on upstream failure */
export async function syncSingleStockQuote(stockId: string, yahooSymbol: string): Promise<QuoteResult | null> {
  const sym = yahooSymbol.trim().toUpperCase();
  const { quotes } = await activeProvider.fetchQuotes([sym]);
  const q = quotes.get(sym);
  if (!q) return null;

  const stock = await prisma.stock.findUnique({ where: { id: stockId } });
  if (!stock) return q;

  const now = new Date();
  await prisma.marketQuote.upsert({
    where: { stockId },
    create: {
      stockId,
      yahooSymbol: sym,
      price: q.price,
      previousClose: q.previousClose ?? null,
      currency: stock.currency,
      source: q.source,
      marketTimestamp: q.marketTimestamp ?? null,
      fetchedAt: now,
      isStale: false,
      lastError: null,
    },
    update: {
      price: q.price,
      previousClose: q.previousClose ?? null,
      source: q.source,
      marketTimestamp: q.marketTimestamp ?? null,
      fetchedAt: now,
      isStale: false,
      lastError: null,
    },
  });

  if (q.name && stock.name === stock.symbol) {
    await prisma.stock.update({
      where: { id: stock.id },
      data: { name: q.name.slice(0, 120) },
    });
  }

  return q;
}

export async function lookupLiveYahooQuote(
  _actor: AuthUser,
  params: { symbol: string; exchangeCode: ExchangeCode; market: Market }
): Promise<QuoteResult> {
  const yahooSymbol = buildYahooTicker(params.symbol, params.exchangeCode);
  const { quotes, errors } = await activeProvider.fetchQuotes([yahooSymbol]);
  const q = quotes.get(yahooSymbol);
  if (!q) {
    throw new Error(errors.get(yahooSymbol) ?? `No Yahoo Finance quote found for ${yahooSymbol}`);
  }
  return q;
}

export async function searchMarketSymbols(
  _actor: AuthUser,
  query: string
): Promise<SymbolSearchResult[]> {
  if (!activeProvider.searchSymbols) return [];
  return activeProvider.searchSymbols(query);
}

export async function refreshMarketQuotes(
  actor: AuthUser,
  options: { force?: boolean; stockIds?: string[] } = {},
  meta?: RequestMeta
): Promise<RefreshPricesResult> {
  assertPermission(actor, PERMISSIONS.MARKET_REFRESH);

  const cacheTtlSeconds = Number(process.env.MARKET_QUOTE_CACHE_TTL_SECONDS ?? "60");
  const cacheCutoff = new Date(Date.now() - cacheTtlSeconds * 1000);

  // Refresh stocks that are actively held, on the global watchlist, or already tracked
  const stocks = await prisma.stock.findMany({
    where: options.stockIds?.length
      ? { id: { in: options.stockIds } }
      : {
          OR: [
            { holdings: { some: { quantity: { gt: 0 } } } },
            { watchlist: { isNot: null } },
            { marketQuote: { isNot: null } },
          ],
        },
    include: { marketQuote: true },
  });

  if (stocks.length === 0) {
    return {
      refreshedCount: 0,
      cachedCount: 0,
      failedCount: 0,
      totalSymbols: 0,
      refreshedAt: new Date().toISOString(),
      provider: activeProvider.name,
      failures: [],
      quotes: [],
    };
  }

  const toFetch = options.force
    ? stocks
    : stocks.filter(
        (s) => !s.marketQuote || s.marketQuote.isStale || s.marketQuote.fetchedAt < cacheCutoff
      );

  const cachedCount = stocks.length - toFetch.length;
  const failures: Array<{ symbol: string; error: string }> = [];
  let refreshedCount = 0;

  if (toFetch.length > 0) {
    const symbols = toFetch.map((s) => s.yahooSymbol);
    const { quotes, errors } = await activeProvider.fetchQuotes(symbols);
    const now = new Date();

    for (const stock of toFetch) {
      const sym = stock.yahooSymbol.toUpperCase();
      const q = quotes.get(sym);
      const err = errors.get(sym);

      if (q) {
        await prisma.marketQuote.upsert({
          where: { stockId: stock.id },
          create: {
            stockId: stock.id,
            yahooSymbol: stock.yahooSymbol,
            price: q.price,
            previousClose: q.previousClose ?? null,
            currency: stock.currency,
            source: q.source,
            marketTimestamp: q.marketTimestamp ?? null,
            fetchedAt: now,
            isStale: false,
            lastError: null,
          },
          update: {
            price: q.price,
            previousClose: q.previousClose ?? null,
            source: q.source,
            marketTimestamp: q.marketTimestamp ?? null,
            fetchedAt: now,
            isStale: false,
            lastError: null,
          },
        });
        refreshedCount += 1;
      } else {
        const message = err ?? "Quote unavailable";
        failures.push({ symbol: stock.yahooSymbol, error: message });
        // Retain last successful quote and mark stale rather than replacing with zero
        if (stock.marketQuote) {
          await prisma.marketQuote.update({
            where: { stockId: stock.id },
            data: {
              isStale: true,
              lastError: message.slice(0, 250),
            },
          });
        }
      }
    }
  }

  const updatedQuotes = await prisma.marketQuote.findMany({
    where: { stockId: { in: stocks.map((s) => s.id) } },
  });

  await recordAuditLog(prisma, {
    actorUserId: actor.id,
    eventType: "MARKET_DATA_REFRESHED",
    entityType: "MarketQuote",
    ipAddress: meta?.ipAddress,
    userAgent: meta?.userAgent,
    metadata: {
      provider: activeProvider.name,
      totalSymbols: stocks.length,
      refreshedCount,
      cachedCount,
      failedCount: failures.length,
      failures,
    },
  });

  return {
    refreshedCount,
    cachedCount,
    failedCount: failures.length,
    totalSymbols: stocks.length,
    refreshedAt: new Date().toISOString(),
    provider: activeProvider.name,
    failures,
    quotes: updatedQuotes.map((uq) => ({
      stockId: uq.stockId,
      yahooSymbol: uq.yahooSymbol,
      price: uq.price.toString(),
      isStale: uq.isStale,
      fetchedAt: uq.fetchedAt.toISOString(),
      source: uq.source,
    })),
  };
}

export async function listTrackedStockQuotes(actor: AuthUser) {
  assertAnyPermission(actor, [
    PERMISSIONS.MARKET_REFRESH,
    PERMISSIONS.PORTFOLIO_VIEW_OWN,
    PERMISSIONS.PORTFOLIO_VIEW_ALL,
    PERMISSIONS.WATCHLIST_VIEW,
  ]);
  const stocks = await prisma.stock.findMany({
    where: {
      OR: [
        { holdings: { some: { quantity: { gt: 0 } } } },
        { watchlist: { isNot: null } },
        { marketQuote: { isNot: null } },
      ],
    },
    orderBy: [{ market: "asc" }, { symbol: "asc" }],
    include: {
      exchange: true,
      marketQuote: true,
    },
  });

  return stocks.map((s) => ({
    stockId: s.id,
    symbol: s.symbol,
    yahooSymbol: s.yahooSymbol,
    name: s.name,
    market: s.market,
    currency: s.currency,
    exchange: s.exchange.code,
    currentLtp: s.marketQuote ? s.marketQuote.price.toString() : null,
    source: s.marketQuote?.source ?? null,
    isStale: s.marketQuote?.isStale ?? true,
    fetchedAt: s.marketQuote?.fetchedAt ? s.marketQuote.fetchedAt.toISOString() : null,
  }));
}

export async function updateManualMarketQuotes(
  actor: AuthUser,
  entries: Array<{ stockId: string; price: string }>,
  meta?: RequestMeta
) {
  assertPermission(actor, PERMISSIONS.MARKET_REFRESH);

  if (entries.length === 0) {
    throw new ValidationError("At least one manual LTP entry is required");
  }

  const stockIds = Array.from(new Set(entries.map((e) => e.stockId)));
  const stocks = await prisma.stock.findMany({
    where: { id: { in: stockIds } },
    include: { marketQuote: true },
  });
  const stockMap = new Map(stocks.map((s) => [s.id, s]));

  const now = new Date();
  const updatedSummary: Array<{
    symbol: string;
    previousPrice: string | null;
    newPrice: string;
  }> = [];

  await prisma.$transaction(async (tx) => {
    for (const entry of entries) {
      const stock = stockMap.get(entry.stockId);
      if (!stock) {
        throw new ValidationError(`Unknown stockId: ${entry.stockId}`);
      }
      const priceDec = roundPrice(d(entry.price));
      if (priceDec.lte(ZERO)) {
        throw new ValidationError(`LTP for ${stock.symbol} must be greater than zero`);
      }
      const priceStr = toStorageStr(priceDec, 6);

      await tx.marketQuote.upsert({
        where: { stockId: stock.id },
        create: {
          stockId: stock.id,
          yahooSymbol: stock.yahooSymbol,
          price: priceStr,
          previousClose: stock.marketQuote?.previousClose ?? null,
          currency: stock.currency,
          source: "MANUAL_ENTRY",
          marketTimestamp: now,
          fetchedAt: now,
          isStale: false,
          lastError: null,
        },
        update: {
          price: priceStr,
          source: "MANUAL_ENTRY",
          marketTimestamp: now,
          fetchedAt: now,
          isStale: false,
          lastError: null,
        },
      });

      updatedSummary.push({
        symbol: stock.yahooSymbol,
        previousPrice: stock.marketQuote ? stock.marketQuote.price.toString() : null,
        newPrice: priceStr,
      });
    }

    await recordAuditLog(tx, {
      actorUserId: actor.id,
      eventType: "MARKET_DATA_MANUAL_OVERRIDE",
      entityType: "MarketQuote",
      ipAddress: meta?.ipAddress,
      userAgent: meta?.userAgent,
      newValue: { updatedCount: updatedSummary.length, entries: updatedSummary },
    });
  });

  return {
    updatedCount: updatedSummary.length,
    updatedAt: now.toISOString(),
    entries: updatedSummary,
  };
}
