import { toFixedStr } from "@/lib/decimal";
import { MarketDataProvider, QuoteResult, SymbolSearchResult } from "./provider";

const DEFAULT_TIMEOUT_MS = Number(process.env.MARKET_DATA_TIMEOUT_MS ?? "8000");
const YAHOO_HOSTS = ["https://query1.finance.yahoo.com", "https://query2.finance.yahoo.com"];

interface YahooChartResponse {
  chart?: {
    result?: Array<{
      meta?: {
        symbol?: string;
        currency?: string;
        shortName?: string;
        longName?: string;
        fullExchangeName?: string;
        regularMarketPrice?: number;
        chartPreviousClose?: number;
        previousClose?: number;
        regularMarketTime?: number;
      };
    }>;
    error?: { description?: string };
  };
}

interface YahooSearchResponse {
  quotes?: Array<{
    symbol?: string;
    shortname?: string;
    longname?: string;
    quoteType?: string;
    exchange?: string;
    exchDisp?: string;
  }>;
}

async function fetchWithYahooFallback<T>(path: string): Promise<T> {
  let lastError: Error | null = null;

  for (const host of YAHOO_HOSTS) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);
    try {
      const res = await fetch(`${host}${path}`, {
        method: "GET",
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
          Accept: "application/json",
        },
        signal: controller.signal,
        cache: "no-store",
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status} from Yahoo Finance (${host})`);
      }

      return (await res.json()) as T;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error("Yahoo Finance request failed");
    } finally {
      clearTimeout(timeout);
    }
  }

  throw lastError ?? new Error("Yahoo Finance unavailable");
}

async function fetchSingleYahooChart(symbol: string): Promise<QuoteResult> {
  const data = await fetchWithYahooFallback<YahooChartResponse>(
    `/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=1d`
  );
  const meta = data.chart?.result?.[0]?.meta;

  if (!meta || typeof meta.regularMarketPrice !== "number" || meta.regularMarketPrice <= 0) {
    const msg = data.chart?.error?.description ?? "Missing regularMarketPrice in Yahoo response";
    throw new Error(msg);
  }

  const prevClose = meta.previousClose ?? meta.chartPreviousClose;
  return {
    symbol,
    price: toFixedStr(meta.regularMarketPrice, 6),
    previousClose:
      typeof prevClose === "number" && prevClose > 0 ? toFixedStr(prevClose, 6) : undefined,
    currency: meta.currency,
    name: meta.longName || meta.shortName,
    exchangeName: meta.fullExchangeName,
    marketTimestamp:
      typeof meta.regularMarketTime === "number"
        ? new Date(meta.regularMarketTime * 1000)
        : null,
    source: "YAHOO_FINANCE",
  };
}

function mapYahooExchange(yahooSymbol: string, exchange?: string, exchDisp?: string): {
  exchange: "NSE" | "BSE" | "NYSE" | "NASDAQ";
  market: "INDIA" | "US";
  currency: "INR" | "USD";
  cleanSymbol: string;
} | null {
  const upper = yahooSymbol.toUpperCase();
  if (upper.endsWith(".NS") || exchange === "NSI") {
    return {
      exchange: "NSE",
      market: "INDIA",
      currency: "INR",
      cleanSymbol: upper.replace(/\.NS$/, ""),
    };
  }
  if (upper.endsWith(".BO") || exchange === "BOM") {
    return {
      exchange: "BSE",
      market: "INDIA",
      currency: "INR",
      cleanSymbol: upper.replace(/\.BO$/, ""),
    };
  }
  const ex = `${exchange ?? ""} ${exchDisp ?? ""}`.toUpperCase();
  if (ex.includes("NASDAQ") || exchange === "NMS" || exchange === "NGM" || exchange === "NCM") {
    return { exchange: "NASDAQ", market: "US", currency: "USD", cleanSymbol: upper };
  }
  if (ex.includes("NYSE") || exchange === "NYQ" || exchange === "ASE") {
    return { exchange: "NYSE", market: "US", currency: "USD", cleanSymbol: upper };
  }
  return null;
}

export class YahooFinanceProvider implements MarketDataProvider {
  public readonly name = "YAHOO_FINANCE";

  async fetchQuotes(symbols: string[]): Promise<{
    quotes: Map<string, QuoteResult>;
    errors: Map<string, string>;
  }> {
    const unique = Array.from(new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean)));
    const quotes = new Map<string, QuoteResult>();
    const errors = new Map<string, string>();

    const batchSize = 5;
    for (let i = 0; i < unique.length; i += batchSize) {
      const batch = unique.slice(i, i + batchSize);
      const settled = await Promise.allSettled(batch.map((sym) => fetchSingleYahooChart(sym)));
      settled.forEach((res, idx) => {
        const sym = batch[idx];
        if (res.status === "fulfilled") {
          quotes.set(sym, res.value);
        } else {
          errors.set(
            sym,
            res.reason instanceof Error ? res.reason.message : "Failed to fetch Yahoo quote"
          );
        }
      });
    }

    return { quotes, errors };
  }

  async fetchUsdInrRate(): Promise<{ rate: string; timestamp: Date; source: string } | null> {
    try {
      const quote = await fetchSingleYahooChart("USDINR=X");
      return {
        rate: quote.price,
        timestamp: quote.marketTimestamp ?? new Date(),
        source: "YAHOO_FINANCE",
      };
    } catch {
      return null;
    }
  }

  async searchSymbols(query: string): Promise<SymbolSearchResult[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];

    const data = await fetchWithYahooFallback<YahooSearchResponse>(
      `/v1/finance/search?q=${encodeURIComponent(trimmed)}&quotesCount=12&newsCount=0`
    );

    const results: SymbolSearchResult[] = [];
    for (const q of data.quotes ?? []) {
      if (!q.symbol) continue;
      if (q.quoteType && q.quoteType !== "EQUITY" && q.quoteType !== "ETF") continue;
      const mapped = mapYahooExchange(q.symbol, q.exchange, q.exchDisp);
      if (!mapped) continue;

      results.push({
        yahooSymbol: q.symbol.toUpperCase(),
        symbol: mapped.cleanSymbol,
        name: q.longname || q.shortname || mapped.cleanSymbol,
        exchange: mapped.exchange,
        market: mapped.market,
        currency: mapped.currency,
      });
    }

    return results;
  }
}
