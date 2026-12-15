import { Currency, Market } from "@prisma/client";
import Decimal from "decimal.js";
import { prisma } from "@/lib/db";
import { add, d, div, mul, roundMoney, sub, toFixedStr, ZERO } from "@/lib/decimal";
import { NotFoundError } from "@/lib/errors";
import { assertCanViewUserPortfolio, assertPermission, AuthUser, PERMISSIONS } from "@/lib/rbac";

export interface HoldingValuation {
  holdingId: string;
  userId: string;
  ownerName: string;
  ownerUsername: string;
  stockId: string;
  symbol: string;
  yahooSymbol: string;
  stockName: string;
  exchange: string;
  market: Market;
  currency: Currency;
  quantity: string;
  averageCostPrice: string;
  currentLtp: string;
  ltpSource: string;
  ltpTimestamp: string | null;
  ltpIsStale: boolean;
  investedValue: string;
  currentMarketValue: string;
  unrealizedPnl: string;
  unrealizedPnlPercent: string;
  realizedPnl: string;
  targetPrice: string | null;
  stopLossPrice: string | null;
  rationale: string | null;
  commentCount: number;
}

export interface MarketPortfolioSummary {
  market: Market;
  currency: Currency;
  totalDeposits: string;
  totalWithdrawals: string;
  availableCash: string;
  investedValue: string;
  currentHoldingsValue: string;
  totalPortfolioValue: string; // availableCash + currentHoldingsValue (same currency only!)
  realizedPnl: string;
  unrealizedPnl: string;
  totalPnl: string;
  totalPnlPercent: string;
  holdingsCount: number;
}

export interface FXInfo {
  baseCurrency: "USD";
  quoteCurrency: "INR";
  rate: string;
  source: string;
  effectiveAt: string;
  disclaimer: string;
}

export interface ConsolidatedSummary {
  reportingCurrency: "INR";
  fx: FXInfo;
  inrCash: string;
  usdCashInrEquivalent: string;
  totalCashInrEquivalent: string;
  inrHoldingsValue: string;
  usdHoldingsInrEquivalent: string;
  totalHoldingsInrEquivalent: string;
  totalPoolValueInrEquivalent: string;
  inrRealizedPnl: string;
  usdRealizedPnlInrEquivalent: string;
  totalRealizedPnlInrEquivalent: string;
  inrUnrealizedPnl: string;
  usdUnrealizedPnlInrEquivalent: string;
  totalUnrealizedPnlInrEquivalent: string;
  totalPnlInrEquivalent: string;
}

export interface UserPortfolioResponse {
  user: {
    id: string;
    username: string;
    fullName: string;
    email: string | null;
    isActive: boolean;
    roles: string[];
  };
  indianSummary: MarketPortfolioSummary;
  usSummary: MarketPortfolioSummary;
  consolidated: ConsolidatedSummary;
  holdings: HoldingValuation[];
  lastValuationRefreshAt: string | null;
}

export function computeHoldingMetrics(params: {
  quantity: Decimal;
  averageCostPrice: Decimal;
  totalCostBasis: Decimal;
  realizedPnl: Decimal;
  currentLtp: Decimal | null;
}) {
  const effectiveLtp = params.currentLtp ?? params.averageCostPrice;
  const investedValue = roundMoney(params.totalCostBasis, 4);
  const currentMarketValue = roundMoney(mul(effectiveLtp, params.quantity), 4);
  // Spec formula: (Current LTP - Average Cost Price) * Remaining Quantity
  const unrealizedPnl = roundMoney(
    mul(sub(effectiveLtp, params.averageCostPrice), params.quantity),
    4
  );
  const unrealizedPnlPercent = investedValue.gt(ZERO)
    ? roundMoney(mul(div(unrealizedPnl, investedValue), 100), 2)
    : ZERO;

  return {
    effectiveLtp,
    investedValue,
    currentMarketValue,
    unrealizedPnl,
    unrealizedPnlPercent,
  };
}

export async function getActiveUsdInrRate(): Promise<FXInfo> {
  const active = await prisma.fXRate.findFirst({
    where: { baseCurrency: Currency.USD, quoteCurrency: Currency.INR, isActive: true },
    orderBy: { effectiveAt: "desc" },
  });

  if (active) {
    return {
      baseCurrency: "USD",
      quoteCurrency: "INR",
      rate: toFixedStr(active.rate, 4),
      source: active.source,
      effectiveAt: active.effectiveAt.toISOString(),
      disclaimer:
        "Converted values are strictly for consolidated reporting. INR and USD wallets remain completely independent.",
    };
  }

  const fallbackRate = process.env.DEFAULT_USD_INR_RATE ?? "85.50";
  return {
    baseCurrency: "USD",
    quoteCurrency: "INR",
    rate: toFixedStr(fallbackRate, 4),
    source: "CONFIG_DEFAULT",
    effectiveAt: new Date().toISOString(),
    disclaimer:
      "Converted values are strictly for consolidated reporting. INR and USD wallets remain completely independent.",
  };
}

export function buildConsolidatedSummary(
  indian: MarketPortfolioSummary,
  us: MarketPortfolioSummary,
  fx: FXInfo
): ConsolidatedSummary {
  const rate = d(fx.rate);
  const usdCashInr = roundMoney(mul(us.availableCash, rate), 2);
  const usdHoldingsInr = roundMoney(mul(us.currentHoldingsValue, rate), 2);
  const usdRealizedInr = roundMoney(mul(us.realizedPnl, rate), 2);
  const usdUnrealizedInr = roundMoney(mul(us.unrealizedPnl, rate), 2);

  const totalCashInr = roundMoney(add(indian.availableCash, usdCashInr), 2);
  const totalHoldingsInr = roundMoney(add(indian.currentHoldingsValue, usdHoldingsInr), 2);
  const totalPoolInr = roundMoney(add(totalCashInr, totalHoldingsInr), 2);
  const totalRealizedInr = roundMoney(add(indian.realizedPnl, usdRealizedInr), 2);
  const totalUnrealizedInr = roundMoney(add(indian.unrealizedPnl, usdUnrealizedInr), 2);
  const totalPnlInr = roundMoney(add(totalRealizedInr, totalUnrealizedInr), 2);

  return {
    reportingCurrency: "INR",
    fx,
    inrCash: toFixedStr(indian.availableCash, 2),
    usdCashInrEquivalent: toFixedStr(usdCashInr, 2),
    totalCashInrEquivalent: toFixedStr(totalCashInr, 2),
    inrHoldingsValue: toFixedStr(indian.currentHoldingsValue, 2),
    usdHoldingsInrEquivalent: toFixedStr(usdHoldingsInr, 2),
    totalHoldingsInrEquivalent: toFixedStr(totalHoldingsInr, 2),
    totalPoolValueInrEquivalent: toFixedStr(totalPoolInr, 2),
    inrRealizedPnl: toFixedStr(indian.realizedPnl, 2),
    usdRealizedPnlInrEquivalent: toFixedStr(usdRealizedInr, 2),
    totalRealizedPnlInrEquivalent: toFixedStr(totalRealizedInr, 2),
    inrUnrealizedPnl: toFixedStr(indian.unrealizedPnl, 2),
    usdUnrealizedPnlInrEquivalent: toFixedStr(usdUnrealizedInr, 2),
    totalUnrealizedPnlInrEquivalent: toFixedStr(totalUnrealizedInr, 2),
    totalPnlInrEquivalent: toFixedStr(totalPnlInr, 2),
  };
}

function summarizeMarket(
  market: Market,
  currency: Currency,
  wallets: Array<{ totalDeposited: Decimal; totalWithdrawn: Decimal; cashBalance: Decimal }>,
  holdings: Array<{
    quantity: Decimal;
    investedValue: Decimal;
    currentMarketValue: Decimal;
    unrealizedPnl: Decimal;
    realizedPnl: Decimal;
  }>
): MarketPortfolioSummary {
  let totalDeposits = ZERO;
  let totalWithdrawals = ZERO;
  let availableCash = ZERO;

  for (const w of wallets) {
    totalDeposits = add(totalDeposits, w.totalDeposited);
    totalWithdrawals = add(totalWithdrawals, w.totalWithdrawn);
    availableCash = add(availableCash, w.cashBalance);
  }

  let investedValue = ZERO;
  let currentHoldingsValue = ZERO;
  let unrealizedPnl = ZERO;
  let realizedPnl = ZERO;
  let activeHoldingsCount = 0;

  for (const h of holdings) {
    realizedPnl = add(realizedPnl, h.realizedPnl);
    if (h.quantity.gt(ZERO)) {
      activeHoldingsCount += 1;
      investedValue = add(investedValue, h.investedValue);
      currentHoldingsValue = add(currentHoldingsValue, h.currentMarketValue);
      unrealizedPnl = add(unrealizedPnl, h.unrealizedPnl);
    }
  }

  const totalPnl = add(realizedPnl, unrealizedPnl);
  const totalPortfolioValue = add(availableCash, currentHoldingsValue);
  const totalPnlPercent = investedValue.gt(ZERO)
    ? roundMoney(mul(div(unrealizedPnl, investedValue), 100), 2)
    : ZERO;

  return {
    market,
    currency,
    totalDeposits: toFixedStr(totalDeposits, 2),
    totalWithdrawals: toFixedStr(totalWithdrawals, 2),
    availableCash: toFixedStr(availableCash, 2),
    investedValue: toFixedStr(investedValue, 2),
    currentHoldingsValue: toFixedStr(currentHoldingsValue, 2),
    totalPortfolioValue: toFixedStr(totalPortfolioValue, 2),
    realizedPnl: toFixedStr(realizedPnl, 2),
    unrealizedPnl: toFixedStr(unrealizedPnl, 2),
    totalPnl: toFixedStr(totalPnl, 2),
    totalPnlPercent: toFixedStr(totalPnlPercent, 2),
    holdingsCount: activeHoldingsCount,
  };
}

export async function getUserPortfolio(
  actor: AuthUser,
  targetUserId: string
): Promise<UserPortfolioResponse> {
  assertCanViewUserPortfolio(actor, targetUserId);

  const [userRecord, fx] = await Promise.all([
    prisma.user.findUnique({
      where: { id: targetUserId },
      include: {
        userRoles: { include: { role: true } },
        wallets: true,
        holdings: {
          include: {
            _count: { select: { comments: true } },
            stock: {
              include: {
                exchange: true,
                marketQuote: true,
              },
            },
          },
          orderBy: [{ market: "asc" }, { stock: { symbol: "asc" } }],
        },
      },
    }),
    getActiveUsdInrRate(),
  ]);

  if (!userRecord) {
    throw new NotFoundError("User not found");
  }

  const refreshTracker: { latest: Date | null } = { latest: null };
  const holdingsOut: HoldingValuation[] = [];
  const indiaHoldingsMetrics: Array<{
    quantity: Decimal;
    investedValue: Decimal;
    currentMarketValue: Decimal;
    unrealizedPnl: Decimal;
    realizedPnl: Decimal;
  }> = [];
  const usHoldingsMetrics: Array<{
    quantity: Decimal;
    investedValue: Decimal;
    currentMarketValue: Decimal;
    unrealizedPnl: Decimal;
    realizedPnl: Decimal;
  }> = [];

  for (const h of userRecord.holdings) {
    const qty = d(h.quantity);
    const avgCost = d(h.averageCostPrice);
    const totalCostBasis = d(h.totalCostBasis);
    const realizedPnl = d(h.realizedPnl);
    const quote = h.stock.marketQuote;
    const currentLtp = quote ? d(quote.price) : null;

    if (quote?.fetchedAt && (!refreshTracker.latest || quote.fetchedAt > refreshTracker.latest)) {
      refreshTracker.latest = quote.fetchedAt;
    }

    const metrics = computeHoldingMetrics({
      quantity: qty,
      averageCostPrice: avgCost,
      totalCostBasis,
      realizedPnl,
      currentLtp,
    });

    const metricEntry = {
      quantity: qty,
      investedValue: metrics.investedValue,
      currentMarketValue: metrics.currentMarketValue,
      unrealizedPnl: metrics.unrealizedPnl,
      realizedPnl,
    };

    if (h.market === Market.INDIA) {
      indiaHoldingsMetrics.push(metricEntry);
    } else {
      usHoldingsMetrics.push(metricEntry);
    }

    if (qty.gt(ZERO)) {
      holdingsOut.push({
        holdingId: h.id,
        userId: userRecord.id,
        ownerName: userRecord.fullName,
        ownerUsername: userRecord.username,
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
        realizedPnl: toFixedStr(realizedPnl, 2),
        targetPrice: h.targetPrice ? toFixedStr(h.targetPrice, 2) : null,
        stopLossPrice: h.stopLossPrice ? toFixedStr(h.stopLossPrice, 2) : null,
        rationale: h.rationale ?? null,
        commentCount: h._count.comments,
      });
    }
  }

  const inrWallets = userRecord.wallets
    .filter((w) => w.currency === Currency.INR)
    .map((w) => ({
      totalDeposited: d(w.totalDeposited),
      totalWithdrawn: d(w.totalWithdrawn),
      cashBalance: d(w.cashBalance),
    }));
  const usdWallets = userRecord.wallets
    .filter((w) => w.currency === Currency.USD)
    .map((w) => ({
      totalDeposited: d(w.totalDeposited),
      totalWithdrawn: d(w.totalWithdrawn),
      cashBalance: d(w.cashBalance),
    }));

  const indianSummary = summarizeMarket(Market.INDIA, Currency.INR, inrWallets, indiaHoldingsMetrics);
  const usSummary = summarizeMarket(Market.US, Currency.USD, usdWallets, usHoldingsMetrics);
  const consolidated = buildConsolidatedSummary(indianSummary, usSummary, fx);

  return {
    user: {
      id: userRecord.id,
      username: userRecord.username,
      fullName: userRecord.fullName,
      email: userRecord.email,
      isActive: userRecord.isActive,
      roles: userRecord.userRoles.map((ur) => ur.role.code),
    },
    indianSummary,
    usSummary,
    consolidated,
    holdings: holdingsOut,
    lastValuationRefreshAt: refreshTracker.latest ? refreshTracker.latest.toISOString() : null,
  };
}

export async function getGlobalDashboard(actor: AuthUser) {
  assertPermission(actor, PERMISSIONS.PORTFOLIO_VIEW_ALL);

  const [users, fx, recentTransactions, pendingWithdrawalsCount] = await Promise.all([
    prisma.user.findMany({
      orderBy: { fullName: "asc" },
      include: {
        userRoles: { include: { role: true } },
        wallets: true,
        holdings: {
          include: {
            _count: { select: { comments: true } },
            stock: {
              include: {
                exchange: true,
                marketQuote: true,
              },
            },
          },
        },
      },
    }),
    getActiveUsdInrRate(),
    prisma.transaction.findMany({
      orderBy: [{ createdAt: "desc" }],
      take: 15,
      include: {
        user: { select: { id: true, username: true, fullName: true } },
        stock: { include: { exchange: true } },
      },
    }),
    prisma.withdrawalRequest.count({ where: { status: "PENDING" } }),
  ]);

  const refreshTracker: { latest: Date | null } = { latest: null };
  const allHoldings: HoldingValuation[] = [];
  const allInrWallets: Array<{ totalDeposited: Decimal; totalWithdrawn: Decimal; cashBalance: Decimal }> = [];
  const allUsdWallets: Array<{ totalDeposited: Decimal; totalWithdrawn: Decimal; cashBalance: Decimal }> = [];
  const allInrHoldings: Array<{
    quantity: Decimal;
    investedValue: Decimal;
    currentMarketValue: Decimal;
    unrealizedPnl: Decimal;
    realizedPnl: Decimal;
  }> = [];
  const allUsdHoldings: Array<{
    quantity: Decimal;
    investedValue: Decimal;
    currentMarketValue: Decimal;
    unrealizedPnl: Decimal;
    realizedPnl: Decimal;
  }> = [];

  const userSummaries = users.map((u) => {
    const uInrWallets = u.wallets
      .filter((w) => w.currency === Currency.INR)
      .map((w) => ({
        totalDeposited: d(w.totalDeposited),
        totalWithdrawn: d(w.totalWithdrawn),
        cashBalance: d(w.cashBalance),
      }));
    const uUsdWallets = u.wallets
      .filter((w) => w.currency === Currency.USD)
      .map((w) => ({
        totalDeposited: d(w.totalDeposited),
        totalWithdrawn: d(w.totalWithdrawn),
        cashBalance: d(w.cashBalance),
      }));

    allInrWallets.push(...uInrWallets);
    allUsdWallets.push(...uUsdWallets);

    const uInrHoldings: typeof allInrHoldings = [];
    const uUsdHoldings: typeof allUsdHoldings = [];

    for (const h of u.holdings) {
      const qty = d(h.quantity);
      const avgCost = d(h.averageCostPrice);
      const totalCostBasis = d(h.totalCostBasis);
      const realizedPnl = d(h.realizedPnl);
      const quote = h.stock.marketQuote;
      const currentLtp = quote ? d(quote.price) : null;

      if (quote?.fetchedAt && (!refreshTracker.latest || quote.fetchedAt > refreshTracker.latest)) {
        refreshTracker.latest = quote.fetchedAt;
      }

      const metrics = computeHoldingMetrics({
        quantity: qty,
        averageCostPrice: avgCost,
        totalCostBasis,
        realizedPnl,
        currentLtp,
      });

      const entry = {
        quantity: qty,
        investedValue: metrics.investedValue,
        currentMarketValue: metrics.currentMarketValue,
        unrealizedPnl: metrics.unrealizedPnl,
        realizedPnl,
      };

      if (h.market === Market.INDIA) {
        uInrHoldings.push(entry);
        allInrHoldings.push(entry);
      } else {
        uUsdHoldings.push(entry);
        allUsdHoldings.push(entry);
      }

      if (qty.gt(ZERO)) {
        allHoldings.push({
          holdingId: h.id,
          userId: u.id,
          ownerName: u.fullName,
          ownerUsername: u.username,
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
          realizedPnl: toFixedStr(realizedPnl, 2),
          targetPrice: h.targetPrice ? toFixedStr(h.targetPrice, 2) : null,
          stopLossPrice: h.stopLossPrice ? toFixedStr(h.stopLossPrice, 2) : null,
          rationale: h.rationale ?? null,
          commentCount: h._count.comments,
        });
      }
    }

    const indian = summarizeMarket(Market.INDIA, Currency.INR, uInrWallets, uInrHoldings);
    const us = summarizeMarket(Market.US, Currency.USD, uUsdWallets, uUsdHoldings);
    const consolidated = buildConsolidatedSummary(indian, us, fx);

    return {
      userId: u.id,
      username: u.username,
      fullName: u.fullName,
      isActive: u.isActive,
      roles: u.userRoles.map((ur) => ur.role.code),
      indian,
      us,
      consolidatedTotalInr: consolidated.totalPoolValueInrEquivalent,
      consolidatedPnlInr: consolidated.totalPnlInrEquivalent,
    };
  });

  const globalIndian = summarizeMarket(Market.INDIA, Currency.INR, allInrWallets, allInrHoldings);
  const globalUs = summarizeMarket(Market.US, Currency.USD, allUsdWallets, allUsdHoldings);
  const globalConsolidated = buildConsolidatedSummary(globalIndian, globalUs, fx);

  // Top performing holdings sorted by unrealized P&L % descending
  const topHoldings = [...allHoldings]
    .sort((a, b) => Number(b.unrealizedPnlPercent) - Number(a.unrealizedPnlPercent))
    .slice(0, 8);

  return {
    totalUsers: users.length,
    activeUsers: users.filter((u) => u.isActive).length,
    pendingWithdrawalsCount,
    indianSummary: globalIndian,
    usSummary: globalUs,
    consolidated: globalConsolidated,
    userPortfolios: userSummaries,
    allHoldings,
    topHoldings,
    recentTransactions: recentTransactions.map((t) => ({
      id: t.id,
      transactionRef: t.transactionRef,
      userId: t.userId,
      ownerName: t.user.fullName,
      ownerUsername: t.user.username,
      type: t.type,
      status: t.status,
      market: t.market,
      currency: t.currency,
      exchange: t.stock.exchange.code,
      symbol: t.stock.symbol,
      stockName: t.stock.name,
      quantity: t.quantity.toString(),
      pricePerShare: toFixedStr(t.pricePerShare, 2),
      netAmount: toFixedStr(t.netAmount, 2),
      realizedPnl: t.realizedPnl ? toFixedStr(t.realizedPnl, 2) : null,
      transactionDate: t.transactionDate.toISOString(),
    })),
    lastValuationRefreshAt: refreshTracker.latest ? refreshTracker.latest.toISOString() : null,
  };
}
