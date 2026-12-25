import { toFixedStr } from "@/lib/decimal";
import { MarketDataProvider, QuoteResult, SymbolSearchResult } from "./provider";

const DEFAULT_TIMEOUT_MS = Number(process.env.MARKET_DATA_TIMEOUT_MS ?? "8000");

interface TvScanResponse {
  data?: Array<{
    s: string; // e.g. "NSE:RELIANCE" or "NASDAQ:AAPL"
    d: [number | null, number | null, string | null, string | null, string | null];
  }>;
}

interface TvSearchHit {
  symbol?: string;
  description?: string;
  type?: string;
  exchange?: string;
}

function toTradingViewIndiaTicker(yahooSymbol: string): string | null {
  const upper = yahooSymbol.trim().toUpperCase();
  if (upper.endsWith(".NS")) return `NSE:${upper.slice(0, -3)}`;
  if (upper.endsWith(".BO")) return `BSE:${upper.slice(0, -3)}`;
  return null;
}

async function postTvScan(
  region: "india" | "america" | "forex",
  tickers: string[]
): Promise<TvScanResponse> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);
  try {
    const res = await fetch(`https://scanner.tradingview.com/${region}/scan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "Mozilla/5.0 (compatible; MeridianPoolTerminal/1.0)",
      },
      body: JSON.stringify({
        symbols: { tickers, query: { types: [] } },
        columns: ["close", "change_abs", "description", "currency", "exchange"],
      }),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} from TradingView ${region} scanner`);
    }
    return (await res.json()) as TvScanResponse;
  } finally {
    clearTimeout(timeout);
  }
}

function parseTvRow(
  originalSymbol: string,
  row: NonNullable<TvScanResponse["data"]>[number]
): QuoteResult | null {
  const [close, changeAbs, description, currency] = row.d;
  if (typeof close !== "number" || !Number.isFinite(close) || close <= 0) {
    return null;
  }
  const prevClose =
    typeof changeAbs === "number" && Number.isFinite(changeAbs) && close - changeAbs > 0
      ? toFixedStr(close - changeAbs, 6)
      : undefined;

  return {
    symbol: originalSymbol,
    price: toFixedStr(close, 6),
    previousClose: prevClose,
    currency: currency ?? undefined,
    name: description ?? undefined,
    exchangeName: row.d[4] ?? undefined,
    marketTimestamp: new Date(),
    source: "TRADINGVIEW",
  };
}

export class TradingViewProvider implements MarketDataProvider {
  public readonly name = "TRADINGVIEW";

  async fetchQuotes(symbols: string[]): Promise<{
    quotes: Map<string, QuoteResult>;
    errors: Map<string, string>;
  }> {
    const unique = Array.from(new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean)));
    const quotes = new Map<string, QuoteResult>();
    const errors = new Map<string, string>();

    const indiaMap = new Map<string, string>(); // tvTicker -> originalSymbol
    const usSymbols: string[] = [];

    for (const sym of unique) {
      const indiaTicker = toTradingViewIndiaTicker(sym);
      if (indiaTicker) {
        indiaMap.set(indiaTicker, sym);
      } else {
        usSymbols.push(sym);
      }
    }

    // 1. Batch Indian NSE/BSE tickers
    if (indiaMap.size > 0) {
      try {
        const res = await postTvScan("india", Array.from(indiaMap.keys()));
        for (const row of res.data ?? []) {
          const orig = indiaMap.get(row.s.toUpperCase());
          if (!orig) continue;
          const parsed = parseTvRow(orig, row);
          if (parsed) quotes.set(orig, parsed);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "TradingView India scan failed";
        for (const orig of indiaMap.values()) {
          errors.set(orig, msg);
        }
      }
    }

    // 2. Batch US tickers (query both NASDAQ and NYSE prefixes in one scan)
    if (usSymbols.length > 0) {
      const tvTickers: string[] = [];
      const tvToOrig = new Map<string, string>();
      for (const sym of usSymbols) {
        const clean = sym.replace(/\.(NS|BO)$/i, "");
        for (const prefix of ["NASDAQ", "NYSE", "AMEX"]) {
          const t = `${prefix}:${clean}`;
          tvTickers.push(t);
          tvToOrig.set(t, sym);
        }
      }

      try {
        const res = await postTvScan("america", tvTickers);
        for (const row of res.data ?? []) {
          const orig = tvToOrig.get(row.s.toUpperCase());
          if (!orig || quotes.has(orig)) continue;
          const parsed = parseTvRow(orig, row);
          if (parsed) quotes.set(orig, parsed);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "TradingView US scan failed";
        for (const sym of usSymbols) {
          errors.set(sym, msg);
        }
      }
    }

    for (const sym of unique) {
      if (!quotes.has(sym) && !errors.has(sym)) {
        errors.set(sym, `Symbol ${sym} not found on TradingView`);
      }
    }

    return { quotes, errors };
  }

  async fetchUsdInrRate(): Promise<{ rate: string; timestamp: Date; source: string } | null> {
    try {
      const res = await postTvScan("forex", ["FX_IDC:USDINR"]);
      const close = res.data?.[0]?.d?.[0];
      if (typeof close === "number" && Number.isFinite(close) && close > 0) {
        return {
          rate: toFixedStr(close, 6),
          timestamp: new Date(),
          source: "TRADINGVIEW",
        };
      }
    } catch {
      // Fallback to open.er-api.com below
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);
    try {
      const res = await fetch("https://open.er-api.com/v6/latest/USD", {
        signal: controller.signal,
        cache: "no-store",
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { rates?: { INR?: number }; time_last_update_unix?: number };
      const inr = data.rates?.INR;
      if (typeof inr === "number" && Number.isFinite(inr) && inr > 0) {
        return {
          rate: toFixedStr(inr, 6),
          timestamp:
            typeof data.time_last_update_unix === "number"
              ? new Date(data.time_last_update_unix * 1000)
              : new Date(),
          source: "OPEN_ER_API",
        };
      }
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
    }

    return null;
  }

  async searchSymbols(query: string): Promise<SymbolSearchResult[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);
    try {
      const url = `https://symbol-search.tradingview.com/symbol_search/v3/?text=${encodeURIComponent(
        trimmed
      )}&hl=0&exchange=&lang=en&search_type=stocks&domain=production`;
      const res = await fetch(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; MeridianPoolTerminal/1.0)",
          Origin: "https://www.tradingview.com",
        },
        signal: controller.signal,
        cache: "no-store",
      });
      if (!res.ok) return [];
      const data = (await res.json()) as { symbols?: TvSearchHit[] };
      const out: SymbolSearchResult[] = [];
      for (const hit of data.symbols ?? []) {
        const sym = hit.symbol?.replace(/<[^>]+>/g, "").trim().toUpperCase();
        const ex = hit.exchange?.trim().toUpperCase();
        if (!sym || !ex) continue;
        if (ex === "NSE" || ex === "BSE") {
          out.push({
            yahooSymbol: `${sym}.${ex === "NSE" ? "NS" : "BO"}`,
            symbol: sym,
            name: hit.description?.replace(/<[^>]+>/g, "").trim() || sym,
            exchange: ex,
            market: "INDIA",
            currency: "INR",
          });
        } else if (ex === "NASDAQ" || ex === "NYSE") {
          out.push({
            yahooSymbol: sym,
            symbol: sym,
            name: hit.description?.replace(/<[^>]+>/g, "").trim() || sym,
            exchange: ex,
            market: "US",
            currency: "USD",
          });
        }
        if (out.length >= 12) break;
      }
      return out;
    } catch {
      return [];
    } finally {
      clearTimeout(timeout);
    }
  }
}
