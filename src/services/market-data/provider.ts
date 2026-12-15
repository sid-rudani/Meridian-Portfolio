export interface QuoteResult {
  symbol: string;
  price: string;
  previousClose?: string;
  currency?: string;
  name?: string;
  exchangeName?: string;
  marketTimestamp?: Date | null;
  source: string;
}

export interface SymbolSearchResult {
  yahooSymbol: string;
  symbol: string;
  name: string;
  exchange: "NSE" | "BSE" | "NYSE" | "NASDAQ";
  market: "INDIA" | "US";
  currency: "INR" | "USD";
}

export interface MarketDataProvider {
  readonly name: string;
  fetchQuotes(symbols: string[]): Promise<{
    quotes: Map<string, QuoteResult>;
    errors: Map<string, string>;
  }>;
  fetchUsdInrRate(): Promise<{
    rate: string;
    timestamp: Date;
    source: string;
  } | null>;
  searchSymbols?(query: string): Promise<SymbolSearchResult[]>;
}
