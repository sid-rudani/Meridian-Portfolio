import { MarketDataProvider, QuoteResult, SymbolSearchResult } from "./provider";
import { TradingViewProvider } from "./tradingview-provider";
import { YahooFinanceProvider } from "./yahoo-provider";

/**
 * Multi-provider free market data service:
 * 1. Primary: TradingView Scanner + Open ER-API FX (zero API key, reliable on VPS IPs)
 * 2. Fallback: Yahoo Finance v8 Chart & Search for any symbols missing from primary
 */
export class MultiMarketDataProvider implements MarketDataProvider {
  public readonly name = "TRADINGVIEW_YAHOO_MULTI";
  private readonly primary = new TradingViewProvider();
  private readonly fallback = new YahooFinanceProvider();

  async fetchQuotes(symbols: string[]): Promise<{
    quotes: Map<string, QuoteResult>;
    errors: Map<string, string>;
  }> {
    const { quotes, errors } = await this.primary.fetchQuotes(symbols);

    const missing = Array.from(errors.keys());
    if (missing.length > 0) {
      const fb = await this.fallback.fetchQuotes(missing);
      for (const [sym, quote] of fb.quotes.entries()) {
        quotes.set(sym, quote);
        errors.delete(sym);
      }
      for (const [sym, err] of fb.errors.entries()) {
        errors.set(sym, `${errors.get(sym) ?? "Primary failed"}; Yahoo fallback: ${err}`);
      }
    }

    return { quotes, errors };
  }

  async fetchUsdInrRate(): Promise<{ rate: string; timestamp: Date; source: string } | null> {
    const primaryFx = await this.primary.fetchUsdInrRate();
    if (primaryFx) return primaryFx;
    return this.fallback.fetchUsdInrRate();
  }

  async searchSymbols(query: string): Promise<SymbolSearchResult[]> {
    const tvResults = await this.primary.searchSymbols(query);
    if (tvResults.length > 0) return tvResults;
    return this.fallback.searchSymbols(query);
  }
}
