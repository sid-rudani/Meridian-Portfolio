import { describe, expect, it, vi } from "vitest";
import Decimal from "decimal.js";
import { calculateBuyImpact, calculateSellImpact } from "@/services/transactions";
import { buildConsolidatedSummary, computeHoldingMetrics } from "@/services/portfolio";
import { TradingViewProvider } from "@/services/market-data/tradingview-provider";
import { InsufficientHoldingsError } from "@/lib/errors";

describe("Financial Accounting Engine (Decimal Precision)", () => {
  it("computes weighted average cost accurately across multiple buys including charges", () => {
    // Buy 1: 10 shares @ 100 + 20 charges = 1020 total cost -> avg = 102.00
    const buy1 = calculateBuyImpact({
      currentQty: new Decimal(0),
      currentTotalCostBasis: new Decimal(0),
      buyQty: new Decimal(10),
      pricePerShare: new Decimal(100),
      charges: new Decimal(20),
    });
    expect(buy1.netAmount.toFixed(4)).toBe("1020.0000");
    expect(buy1.newQuantity.toFixed(2)).toBe("10.00");
    expect(buy1.newAverageCostPrice.toFixed(4)).toBe("102.0000");

    // Buy 2: 20 shares @ 130 + 40 charges = 2640 total cost
    // Combined: 30 shares, total cost = 3660, avg = 122.00
    const buy2 = calculateBuyImpact({
      currentQty: buy1.newQuantity,
      currentTotalCostBasis: buy1.newTotalCostBasis,
      buyQty: new Decimal(20),
      pricePerShare: new Decimal(130),
      charges: new Decimal(40),
    });
    expect(buy2.netAmount.toFixed(4)).toBe("2640.0000");
    expect(buy2.newQuantity.toFixed(2)).toBe("30.00");
    expect(buy2.newTotalCostBasis.toFixed(4)).toBe("3660.0000");
    expect(buy2.newAverageCostPrice.toFixed(4)).toBe("122.0000");
  });

  it("computes partial sale realized P&L and preserves remaining cost basis", () => {
    // Holding 30 shares @ avg 122.00 (total cost 3660.00)
    // Sell 12 shares @ 150.00 - 30 charges => net proceeds = 1770.00
    // Cost basis sold = 12 * 122 = 1464.00 => realized P&L = 306.00
    // Remaining: 18 shares, cost basis = 2196.00, avg = 122.00
    const sell = calculateSellImpact({
      currentQty: new Decimal(30),
      currentTotalCostBasis: new Decimal(3660),
      currentAverageCostPrice: new Decimal(122),
      sellQty: new Decimal(12),
      pricePerShare: new Decimal(150),
      charges: new Decimal(30),
    });

    expect(sell.netAmount.toFixed(2)).toBe("1770.00");
    expect(sell.costBasisUsed.toFixed(2)).toBe("1464.00");
    expect(sell.realizedPnl.toFixed(2)).toBe("306.00");
    expect(sell.remainingQuantity.toFixed(2)).toBe("18.00");
    expect(sell.remainingTotalCostBasis.toFixed(2)).toBe("2196.00");
    expect(sell.remainingAverageCostPrice.toFixed(2)).toBe("122.00");
  });

  it("prevents selling more shares than owned", () => {
    expect(() =>
      calculateSellImpact({
        currentQty: new Decimal(5),
        currentTotalCostBasis: new Decimal(500),
        currentAverageCostPrice: new Decimal(100),
        sellQty: new Decimal(6),
        pricePerShare: new Decimal(120),
        charges: new Decimal(0),
      })
    ).toThrow(InsufficientHoldingsError);
  });

  it("computes unrealized P&L and consolidated INR equivalent strictly for reporting", () => {
    const metrics = computeHoldingMetrics({
      quantity: new Decimal(10),
      averageCostPrice: new Decimal(200),
      totalCostBasis: new Decimal(2000),
      realizedPnl: new Decimal(0),
      currentLtp: new Decimal(245),
    });
    expect(metrics.currentMarketValue.toFixed(2)).toBe("2450.00");
    expect(metrics.unrealizedPnl.toFixed(2)).toBe("450.00");
    expect(metrics.unrealizedPnlPercent.toFixed(2)).toBe("22.50");

    const consolidated = buildConsolidatedSummary(
      {
        market: "INDIA",
        currency: "INR",
        totalDeposits: "100000.00",
        totalWithdrawals: "0.00",
        availableCash: "40000.00",
        investedValue: "60000.00",
        currentHoldingsValue: "70000.00",
        totalPortfolioValue: "110000.00",
        realizedPnl: "5000.00",
        unrealizedPnl: "10000.00",
        totalPnl: "15000.00",
        totalPnlPercent: "16.67",
        holdingsCount: 1,
      },
      {
        market: "US",
        currency: "USD",
        totalDeposits: "2000.00",
        totalWithdrawals: "0.00",
        availableCash: "500.00",
        investedValue: "1500.00",
        currentHoldingsValue: "1800.00",
        totalPortfolioValue: "2300.00",
        realizedPnl: "100.00",
        unrealizedPnl: "300.00",
        totalPnl: "400.00",
        totalPnlPercent: "20.00",
        holdingsCount: 1,
      },
      {
        baseCurrency: "USD",
        quoteCurrency: "INR",
        rate: "85.0000",
        source: "MANUAL",
        effectiveAt: "2026-12-14T00:00:00.000Z",
        disclaimer: "Reporting only",
      }
    );

    // 40,000 + (500 * 85 = 42,500) = 82,500
    expect(consolidated.totalCashInrEquivalent).toBe("82500.00");
    // 70,000 + (1800 * 85 = 153,000) = 223,000
    expect(consolidated.totalHoldingsInrEquivalent).toBe("223000.00");
    // 82,500 + 223,000 = 305,500
    expect(consolidated.totalPoolValueInrEquivalent).toBe("305500.00");
    // Realized: 5,000 + 8,500 = 13,500; Unrealized: 10,000 + 25,500 = 35,500; Total P&L = 49,000
    expect(consolidated.totalPnlInrEquivalent).toBe("49000.00");
  });

  it("parses NSE/BSE/US quotes cleanly in TradingViewProvider", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/india/scan")) {
        return new Response(
          JSON.stringify({
            data: [{ s: "NSE:RELIANCE", d: [1228.8, -6.2, "Reliance Industries", "INR", "NSE"] }],
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          data: [{ s: "NASDAQ:AAPL", d: [345.67, 2.1, "Apple Inc", "USD", "NASDAQ"] }],
        }),
        { status: 200 }
      );
    });

    try {
      const provider = new TradingViewProvider();
      const { quotes, errors } = await provider.fetchQuotes(["RELIANCE.NS", "AAPL"]);
      expect(errors.size).toBe(0);
      expect(quotes.get("RELIANCE.NS")?.price).toBe("1228.800000");
      expect(quotes.get("RELIANCE.NS")?.source).toBe("TRADINGVIEW");
      expect(quotes.get("AAPL")?.price).toBe("345.670000");
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
