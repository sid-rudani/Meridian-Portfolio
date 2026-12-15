import { ExchangeCode, Market } from "@prisma/client";
import { prisma } from "@/lib/db";
import { recordAuditLog } from "@/lib/audit";
import { RequestMeta } from "@/lib/auth";
import { assertPermission, AuthUser, PERMISSIONS } from "@/lib/rbac";
import { MarketDataProvider, QuoteResult, SymbolSearchResult } from "./provider";
import { YahooFinanceProvider } from "./yahoo-provider";

let activeProvider: MarketDataProvider = new YahooFinanceProvider();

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
