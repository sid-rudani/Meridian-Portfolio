import {
  CashLedgerEntryType,
  Currency,
  ExchangeCode,
  Market,
  Prisma,
  TransactionStatus,
  TransactionType,
  CorrectionType,
} from "@prisma/client";
import Decimal from "decimal.js";
import { prisma } from "@/lib/db";
import {
  add,
  d,
  div,
  mul,
  roundMoney,
  roundPrice,
  roundQty,
  sub,
  toStorageStr,
  ZERO,
} from "@/lib/decimal";
import { recordAuditLog } from "@/lib/audit";
import { RequestMeta } from "@/lib/auth";
import { generateRef } from "@/lib/refs";
import {
  ConflictError,
  InsufficientFundsError,
  InsufficientHoldingsError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import {
  assertCanTradeForUser,
  assertCanViewUserPortfolio,
  assertPermission,
  AuthUser,
  hasPermission,
  PERMISSIONS,
} from "@/lib/rbac";
import { syncSingleStockQuote } from "./market-data";
import { lockWalletForUpdate } from "./wallets";

export interface WeightedAvgBuyResult {
  newQuantity: Decimal;
  newTotalCostBasis: Decimal;
  newAverageCostPrice: Decimal;
}

export interface WeightedAvgSellResult {
  remainingQuantity: Decimal;
  remainingTotalCostBasis: Decimal;
  remainingAverageCostPrice: Decimal;
  costBasisUsed: Decimal;
  realizedPnl: Decimal;
}

/** Pure accounting calculation for BUY using weighted average cost (including charges) */
export function calculateBuyImpact(params: {
  currentQty: Decimal;
  currentTotalCostBasis: Decimal;
  buyQty: Decimal;
  pricePerShare: Decimal;
  charges: Decimal;
}): WeightedAvgBuyResult & { grossAmount: Decimal; netAmount: Decimal } {
  const grossAmount = roundMoney(mul(params.buyQty, params.pricePerShare), 4);
  const netAmount = roundMoney(add(grossAmount, params.charges), 4);
  const newQuantity = roundQty(add(params.currentQty, params.buyQty));
  const newTotalCostBasis = roundMoney(add(params.currentTotalCostBasis, netAmount), 4);
  const newAverageCostPrice = roundPrice(div(newTotalCostBasis, newQuantity));

  return {
    grossAmount,
    netAmount,
    newQuantity,
    newTotalCostBasis,
    newAverageCostPrice,
  };
}

/** Pure accounting calculation for SELL using weighted average cost immediately prior to sale */
export function calculateSellImpact(params: {
  currentQty: Decimal;
  currentTotalCostBasis: Decimal;
  currentAverageCostPrice: Decimal;
  sellQty: Decimal;
  pricePerShare: Decimal;
  charges: Decimal;
}): WeightedAvgSellResult & { grossAmount: Decimal; netAmount: Decimal } {
  if (params.sellQty.gt(params.currentQty)) {
    throw new InsufficientHoldingsError(
      `Cannot sell ${params.sellQty.toString()} shares; only ${params.currentQty.toString()} shares held.`
    );
  }

  const grossAmount = roundMoney(mul(params.sellQty, params.pricePerShare), 4);
  const netAmount = roundMoney(sub(grossAmount, params.charges), 4);
  if (netAmount.lt(ZERO)) {
    throw new ValidationError("Brokerage and charges cannot exceed gross sale proceeds");
  }

  const isFullExit = params.sellQty.eq(params.currentQty);
  const costBasisUsed = isFullExit
    ? roundMoney(params.currentTotalCostBasis, 4)
    : roundMoney(mul(params.currentAverageCostPrice, params.sellQty), 4);

  const realizedPnl = roundMoney(sub(netAmount, costBasisUsed), 4);
  const remainingQuantity = isFullExit ? ZERO : roundQty(sub(params.currentQty, params.sellQty));
  const remainingTotalCostBasis = isFullExit
    ? ZERO
    : roundMoney(sub(params.currentTotalCostBasis, costBasisUsed), 4);
  const remainingAverageCostPrice = isFullExit
    ? ZERO
    : roundPrice(div(remainingTotalCostBasis, remainingQuantity));

  return {
    grossAmount,
    netAmount,
    remainingQuantity,
    remainingTotalCostBasis,
    remainingAverageCostPrice,
    costBasisUsed,
    realizedPnl,
  };
}

export function validateMarketExchange(market: Market, exchangeCode: ExchangeCode): Currency {
  if (market === Market.INDIA) {
    if (exchangeCode !== ExchangeCode.NSE && exchangeCode !== ExchangeCode.BSE) {
      throw new ValidationError("Indian market transactions must use NSE or BSE exchange");
    }
    return Currency.INR;
  }
  if (exchangeCode !== ExchangeCode.NYSE && exchangeCode !== ExchangeCode.NASDAQ) {
    throw new ValidationError("US market transactions must use NYSE or NASDAQ exchange");
  }
  return Currency.USD;
}

export function buildYahooSymbol(symbol: string, exchangeCode: ExchangeCode): string {
  const clean = symbol.trim().toUpperCase();
  if (exchangeCode === ExchangeCode.NSE) {
    return clean.endsWith(".NS") ? clean : `${clean}.NS`;
  }
  if (exchangeCode === ExchangeCode.BSE) {
    return clean.endsWith(".BO") ? clean : `${clean}.BO`;
  }
  return clean.replace(/\.(NS|BO)$/i, "");
}

export function stripExchangeSuffix(symbol: string): string {
  return symbol.trim().toUpperCase().replace(/\.(NS|BO)$/i, "");
}

export async function resolveOrCreateStock(
  tx: Prisma.TransactionClient,
  params: {
    symbol: string;
    stockName?: string;
    market: Market;
    exchangeCode: ExchangeCode;
  }
) {
  const currency = validateMarketExchange(params.market, params.exchangeCode);
  const exchange = await tx.exchange.findUnique({ where: { code: params.exchangeCode } });
  if (!exchange) {
    throw new NotFoundError(`Exchange ${params.exchangeCode} is not configured`);
  }

  const baseSymbol = stripExchangeSuffix(params.symbol);
  const yahooSymbol = buildYahooSymbol(baseSymbol, params.exchangeCode);

  let stock = await tx.stock.findUnique({
    where: { symbol_exchangeId: { symbol: baseSymbol, exchangeId: exchange.id } },
  });

  if (!stock) {
    stock = await tx.stock.create({
      data: {
        symbol: baseSymbol,
        yahooSymbol,
        name: params.stockName?.trim() || baseSymbol,
        market: params.market,
        currency,
        exchangeId: exchange.id,
      },
    });
  } else if (params.stockName && stock.name === stock.symbol && params.stockName.trim() !== "") {
    stock = await tx.stock.update({
      where: { id: stock.id },
      data: { name: params.stockName.trim() },
    });
  }

  return stock;
}

async function lockOrCreateHolding(
  tx: Prisma.TransactionClient,
  params: {
    userId: string;
    walletId: string;
    stockId: string;
    market: Market;
    currency: Currency;
  }
) {
  const existing = await tx.$queryRaw<
    Array<{
      id: string;
      userId: string;
      walletId: string;
      stockId: string;
      quantity: Prisma.Decimal;
      averageCostPrice: Prisma.Decimal;
      totalCostBasis: Prisma.Decimal;
      realizedPnl: Prisma.Decimal;
    }>
  >`SELECT "id", "userId", "walletId", "stockId", "quantity", "averageCostPrice", "totalCostBasis", "realizedPnl"
    FROM "Holding"
    WHERE "userId" = ${params.userId} AND "stockId" = ${params.stockId}
    FOR UPDATE`;

  if (existing.length > 0) {
    return existing[0];
  }

  return tx.holding.create({
    data: {
      userId: params.userId,
      walletId: params.walletId,
      stockId: params.stockId,
      market: params.market,
      currency: params.currency,
      quantity: "0",
      averageCostPrice: "0",
      totalCostBasis: "0",
      realizedPnl: "0",
    },
  });
}

export interface RecordTransactionInput {
  userId: string;
  type: TransactionType;
  market: Market;
  exchangeCode: ExchangeCode;
  symbol: string;
  stockName?: string;
  quantity: string;
  pricePerShare: string;
  charges: string;
  transactionDate: string;
  targetPrice?: string;
  stopLossPrice?: string;
  notes?: string;
  idempotencyKey?: string;
}

async function executeTradeInTx(
  tx: Prisma.TransactionClient,
  actor: AuthUser,
  input: RecordTransactionInput,
  meta: RequestMeta
) {
  const currency = validateMarketExchange(input.market, input.exchangeCode);

  const qty = roundQty(input.quantity);
  const price = roundPrice(input.pricePerShare);
  const charges = roundMoney(input.charges ?? "0", 4);
  if (qty.lte(ZERO) || price.lte(ZERO) || charges.lt(ZERO)) {
    throw new ValidationError("Quantity and price must be positive; charges must be non-negative");
  }

  const parsedDate = new Date(input.transactionDate);
  if (Number.isNaN(parsedDate.getTime())) {
    throw new ValidationError("Invalid transaction date");
  }

  const targetUser = await tx.user.findUnique({ where: { id: input.userId } });
  if (!targetUser || !targetUser.isActive) {
    throw new NotFoundError("Target portfolio owner not found or inactive");
  }

  const wallet = await lockWalletForUpdate(tx, input.userId, currency);
  const stock = await resolveOrCreateStock(tx, {
    symbol: input.symbol,
    stockName: input.stockName,
    market: input.market,
    exchangeCode: input.exchangeCode,
  });
  const holding = await lockOrCreateHolding(tx, {
    userId: input.userId,
    walletId: wallet.id,
    stockId: stock.id,
    market: input.market,
    currency,
  });

  const cashBefore = d(wallet.cashBalance);
  const oldQty = d(holding.quantity);
  const oldTotalCostBasis = d(holding.totalCostBasis);
  const oldAvgCost = d(holding.averageCostPrice);
  const oldRealizedPnl = d(holding.realizedPnl);

  if (input.type === TransactionType.BUY) {
    if (!input.targetPrice || !input.stopLossPrice || !input.notes || input.notes.trim().length < 3) {
      throw new ValidationError(
        "Target price, Stop Loss price, and a buy comment/reason are required for BUY transactions"
      );
    }
    const targetDec = roundPrice(input.targetPrice);
    const slDec = roundPrice(input.stopLossPrice);
    if (targetDec.lte(ZERO) || slDec.lte(ZERO)) {
      throw new ValidationError("Target price and Stop Loss price must be greater than zero");
    }

    const impact = calculateBuyImpact({
      currentQty: oldQty,
      currentTotalCostBasis: oldTotalCostBasis,
      buyQty: qty,
      pricePerShare: price,
      charges,
    });

    if (impact.netAmount.gt(cashBefore)) {
      throw new InsufficientFundsError(
        `Insufficient ${currency} wallet balance. Required: ${toStorageStr(impact.netAmount, 2)}, Available: ${toStorageStr(cashBefore, 2)}`
      );
    }

    const cashAfter = roundMoney(sub(cashBefore, impact.netAmount), 4);

    await tx.wallet.update({
      where: { id: wallet.id },
      data: { cashBalance: toStorageStr(cashAfter), version: { increment: 1 } },
    });

    await tx.holding.update({
      where: { id: holding.id },
      data: {
        quantity: toStorageStr(impact.newQuantity, 6),
        averageCostPrice: toStorageStr(impact.newAverageCostPrice, 6),
        totalCostBasis: toStorageStr(impact.newTotalCostBasis, 4),
        targetPrice: toStorageStr(targetDec, 6),
        stopLossPrice: toStorageStr(slDec, 6),
        rationale: input.notes.trim(),
      },
    });

    const txn = await tx.transaction.create({
      data: {
        transactionRef: generateRef(`BUY-${currency}`),
        idempotencyKey: input.idempotencyKey || null,
        userId: input.userId,
        createdById: actor.id,
        walletId: wallet.id,
        stockId: stock.id,
        market: input.market,
        currency,
        type: TransactionType.BUY,
        status: TransactionStatus.POSTED,
        quantity: toStorageStr(qty, 6),
        pricePerShare: toStorageStr(price, 6),
        grossAmount: toStorageStr(impact.grossAmount, 4),
        charges: toStorageStr(charges, 4),
        netAmount: toStorageStr(impact.netAmount, 4),
        avgCostAfter: toStorageStr(impact.newAverageCostPrice, 6),
        targetPrice: toStorageStr(targetDec, 6),
        stopLossPrice: toStorageStr(slDec, 6),
        transactionDate: parsedDate,
        notes: input.notes.trim(),
      },
      include: { stock: { include: { exchange: true } } },
    });

    await tx.cashLedgerEntry.create({
      data: {
        entryRef: generateRef("LEDGER"),
        walletId: wallet.id,
        userId: input.userId,
        currency,
        entryType: CashLedgerEntryType.BUY_DEBIT,
        amount: toStorageStr(impact.netAmount.negated()),
        balanceBefore: toStorageStr(cashBefore),
        balanceAfter: toStorageStr(cashAfter),
        referenceId: txn.id,
        referenceType: "Transaction",
        description: `BUY ${toStorageStr(qty, 4)} ${stock.yahooSymbol} @ ${toStorageStr(price, 2)} (Ref: ${txn.transactionRef})`,
        createdById: actor.id,
      },
    });

    await recordAuditLog(tx, {
      actorUserId: actor.id,
      affectedUserId: input.userId,
      eventType: "TRANSACTION_BUY_RECORDED",
      entityType: "Transaction",
      entityId: txn.id,
      previousValue: {
        cashBalance: toStorageStr(cashBefore),
        holdingQty: toStorageStr(oldQty, 6),
        avgCost: toStorageStr(oldAvgCost, 6),
      },
      newValue: {
        transactionRef: txn.transactionRef,
        stock: stock.yahooSymbol,
        quantity: toStorageStr(qty, 6),
        pricePerShare: toStorageStr(price, 6),
        charges: toStorageStr(charges, 4),
        totalCost: toStorageStr(impact.netAmount, 4),
        targetPrice: toStorageStr(targetDec, 6),
        stopLossPrice: toStorageStr(slDec, 6),
        reason: input.notes.trim(),
        cashBalance: toStorageStr(cashAfter),
        holdingQty: toStorageStr(impact.newQuantity, 6),
        avgCost: toStorageStr(impact.newAverageCostPrice, 6),
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return txn;
  }

  // SELL flow
  const impact = calculateSellImpact({
    currentQty: oldQty,
    currentTotalCostBasis: oldTotalCostBasis,
    currentAverageCostPrice: oldAvgCost,
    sellQty: qty,
    pricePerShare: price,
    charges,
  });

  const cashAfter = roundMoney(add(cashBefore, impact.netAmount), 4);
  const newRealizedPnl = roundMoney(add(oldRealizedPnl, impact.realizedPnl), 4);

  await tx.wallet.update({
    where: { id: wallet.id },
    data: { cashBalance: toStorageStr(cashAfter), version: { increment: 1 } },
  });

  await tx.holding.update({
    where: { id: holding.id },
    data: {
      quantity: toStorageStr(impact.remainingQuantity, 6),
      averageCostPrice: toStorageStr(impact.remainingAverageCostPrice, 6),
      totalCostBasis: toStorageStr(impact.remainingTotalCostBasis, 4),
      realizedPnl: toStorageStr(newRealizedPnl, 4),
    },
  });

  const txn = await tx.transaction.create({
    data: {
      transactionRef: generateRef(`SELL-${currency}`),
      idempotencyKey: input.idempotencyKey || null,
      userId: input.userId,
      createdById: actor.id,
      walletId: wallet.id,
      stockId: stock.id,
      market: input.market,
      currency,
      type: TransactionType.SELL,
      status: TransactionStatus.POSTED,
      quantity: toStorageStr(qty, 6),
      pricePerShare: toStorageStr(price, 6),
      grossAmount: toStorageStr(impact.grossAmount, 4),
      charges: toStorageStr(charges, 4),
      netAmount: toStorageStr(impact.netAmount, 4),
      costBasisUsed: toStorageStr(impact.costBasisUsed, 4),
      realizedPnl: toStorageStr(impact.realizedPnl, 4),
      avgCostAfter: toStorageStr(impact.remainingAverageCostPrice, 6),
      transactionDate: parsedDate,
      notes: input.notes?.trim() || null,
    },
    include: { stock: { include: { exchange: true } } },
  });

  await tx.cashLedgerEntry.create({
    data: {
      entryRef: generateRef("LEDGER"),
      walletId: wallet.id,
      userId: input.userId,
      currency,
      entryType: CashLedgerEntryType.SELL_CREDIT,
      amount: toStorageStr(impact.netAmount),
      balanceBefore: toStorageStr(cashBefore),
      balanceAfter: toStorageStr(cashAfter),
      referenceId: txn.id,
      referenceType: "Transaction",
      description: `SELL ${toStorageStr(qty, 4)} ${stock.yahooSymbol} @ ${toStorageStr(price, 2)} (Ref: ${txn.transactionRef})`,
      createdById: actor.id,
    },
  });

  await recordAuditLog(tx, {
    actorUserId: actor.id,
    affectedUserId: input.userId,
    eventType: "TRANSACTION_SELL_RECORDED",
    entityType: "Transaction",
    entityId: txn.id,
    previousValue: {
      cashBalance: toStorageStr(cashBefore),
      holdingQty: toStorageStr(oldQty, 6),
      avgCost: toStorageStr(oldAvgCost, 6),
    },
    newValue: {
      transactionRef: txn.transactionRef,
      stock: stock.yahooSymbol,
      quantity: toStorageStr(qty, 6),
      pricePerShare: toStorageStr(price, 6),
      charges: toStorageStr(charges, 4),
      netProceeds: toStorageStr(impact.netAmount, 4),
      costBasisUsed: toStorageStr(impact.costBasisUsed, 4),
      realizedPnl: toStorageStr(impact.realizedPnl, 4),
      cashBalance: toStorageStr(cashAfter),
      holdingQty: toStorageStr(impact.remainingQuantity, 6),
    },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return txn;
}

export async function recordStockTransaction(
  actor: AuthUser,
  input: RecordTransactionInput,
  meta: RequestMeta
) {
  assertCanTradeForUser(actor, input.userId);

  if (input.idempotencyKey) {
    const existing = await prisma.transaction.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (existing) {
      throw new ConflictError("Duplicate transaction request ignored (idempotency key already used)");
    }
  }

  const txn = await prisma.$transaction((tx) => executeTradeInTx(tx, actor, input, meta));
  // Fetch live Yahoo Finance quote for this stock if missing or stale (non-blocking)
  syncSingleStockQuote(txn.stockId, txn.stock.yahooSymbol).catch(() => {});
  return txn;
}

/**
 * Replays all remaining POSTED transactions for a (userId, stockId) holding in chronological order
 * so that reversals or replacements always leave exact weighted-average cost basis and realized P&L.
 */
async function recomputeHoldingFromPostedTransactions(
  tx: Prisma.TransactionClient,
  userId: string,
  stockId: string
) {
  const posted = await tx.transaction.findMany({
    where: {
      userId,
      stockId,
      status: TransactionStatus.POSTED,
    },
    orderBy: [{ transactionDate: "asc" }, { createdAt: "asc" }],
  });

  let qty = ZERO;
  let totalCostBasis = ZERO;
  let avgCost = ZERO;
  let totalRealizedPnl = ZERO;

  for (const t of posted) {
    const tQty = d(t.quantity);
    const tPrice = d(t.pricePerShare);
    const tCharges = d(t.charges);

    if (t.type === TransactionType.BUY) {
      const impact = calculateBuyImpact({
        currentQty: qty,
        currentTotalCostBasis: totalCostBasis,
        buyQty: tQty,
        pricePerShare: tPrice,
        charges: tCharges,
      });
      qty = impact.newQuantity;
      totalCostBasis = impact.newTotalCostBasis;
      avgCost = impact.newAverageCostPrice;
    } else {
      const impact = calculateSellImpact({
        currentQty: qty,
        currentTotalCostBasis: totalCostBasis,
        currentAverageCostPrice: avgCost,
        sellQty: tQty,
        pricePerShare: tPrice,
        charges: tCharges,
      });
      qty = impact.remainingQuantity;
      totalCostBasis = impact.remainingTotalCostBasis;
      avgCost = impact.remainingAverageCostPrice;
      totalRealizedPnl = roundMoney(add(totalRealizedPnl, impact.realizedPnl), 4);
    }
  }

  await tx.holding.updateMany({
    where: { userId, stockId },
    data: {
      quantity: toStorageStr(qty, 6),
      averageCostPrice: toStorageStr(avgCost, 6),
      totalCostBasis: toStorageStr(totalCostBasis, 4),
      realizedPnl: toStorageStr(totalRealizedPnl, 4),
    },
  });

  return {
    quantity: toStorageStr(qty, 6),
    averageCostPrice: toStorageStr(avgCost, 6),
    totalCostBasis: toStorageStr(totalCostBasis, 4),
    realizedPnl: toStorageStr(totalRealizedPnl, 4),
  };
}

export interface CorrectTransactionInput {
  reason: string;
  replacement?: Omit<RecordTransactionInput, "userId" | "idempotencyKey">;
}

export async function correctOrReverseTransaction(
  actor: AuthUser,
  transactionId: string,
  input: CorrectTransactionInput,
  meta: RequestMeta
) {
  assertPermission(
    actor,
    PERMISSIONS.TRANSACTIONS_CORRECT,
    "You do not have permission to correct or reverse transactions"
  );

  return prisma.$transaction(async (tx) => {
    const originalRows = await tx.$queryRaw<
      Array<{
        id: string;
        transactionRef: string;
        userId: string;
        walletId: string;
        stockId: string;
        market: Market;
        currency: Currency;
        type: TransactionType;
        status: TransactionStatus;
        quantity: Prisma.Decimal;
        pricePerShare: Prisma.Decimal;
        charges: Prisma.Decimal;
        netAmount: Prisma.Decimal;
      }>
    >`SELECT "id", "transactionRef", "userId", "walletId", "stockId", "market", "currency", "type", "status", "quantity", "pricePerShare", "charges", "netAmount"
      FROM "Transaction"
      WHERE "id" = ${transactionId}
      FOR UPDATE`;

    if (!originalRows || originalRows.length === 0) {
      throw new NotFoundError("Transaction not found");
    }
    const orig = originalRows[0];

    if (orig.status === TransactionStatus.REVERSED) {
      throw new ConflictError(`Transaction ${orig.transactionRef} has already been reversed`);
    }

    const wallet = await lockWalletForUpdate(tx, orig.userId, orig.currency);
    const holding = await lockOrCreateHolding(tx, {
      userId: orig.userId,
      walletId: wallet.id,
      stockId: orig.stockId,
      market: orig.market,
      currency: orig.currency,
    });

    const cashBefore = d(wallet.cashBalance);
    const origNet = d(orig.netAmount);
    const snapshotBefore = {
      transactionRef: orig.transactionRef,
      type: orig.type,
      quantity: orig.quantity.toString(),
      pricePerShare: orig.pricePerShare.toString(),
      charges: orig.charges.toString(),
      netAmount: orig.netAmount.toString(),
      cashBalance: toStorageStr(cashBefore),
      holdingQuantity: holding.quantity.toString(),
      holdingAvgCost: holding.averageCostPrice.toString(),
    };

    // Reverse cash effect on the wallet
    let cashDelta: Decimal;
    let ledgerType: CashLedgerEntryType;
    if (orig.type === TransactionType.BUY) {
      // Reversing a BUY credits cash back
      cashDelta = origNet;
      ledgerType = CashLedgerEntryType.REVERSAL_CREDIT;
    } else {
      // Reversing a SELL debits the previously credited net proceeds
      cashDelta = origNet.negated();
      ledgerType = CashLedgerEntryType.REVERSAL_DEBIT;
    }

    const cashAfterReversal = roundMoney(add(cashBefore, cashDelta), 4);
    if (cashAfterReversal.lt(ZERO) && !input.replacement) {
      throw new InsufficientFundsError(
        `Cannot reverse SELL ${orig.transactionRef}: wallet cash balance (${toStorageStr(cashBefore, 2)}) is insufficient to claw back proceeds (${toStorageStr(origNet, 2)}).`
      );
    }

    const correctionType = input.replacement
      ? CorrectionType.REPLACEMENT
      : CorrectionType.REVERSAL;

    const correction = await tx.transactionCorrection.create({
      data: {
        correctionRef: generateRef("COR"),
        originalTransactionId: orig.id,
        userId: orig.userId,
        createdById: actor.id,
        correctionType,
        reason: input.reason.trim(),
        snapshotBefore,
        snapshotAfter: {},
      },
    });

    await tx.transaction.update({
      where: { id: orig.id },
      data: {
        status: TransactionStatus.REVERSED,
        reversedByCorrectionId: correction.id,
      },
    });

    // Apply cash reversal if cashAfterReversal >= 0, or if replacement will run next we still check non-negative after replacement
    // Wait: SQL CHECK constraint on Wallet requires cashBalance >= 0 at every UPDATE!
    // So if reversing SELL + posting smaller replacement causes temporary negative, handle carefully:
    if (cashAfterReversal.lt(ZERO) && input.replacement) {
      throw new InsufficientFundsError(
        `Wallet cash balance (${toStorageStr(cashBefore, 2)}) is insufficient to reverse original SELL before posting replacement.`
      );
    }

    await tx.wallet.update({
      where: { id: wallet.id },
      data: { cashBalance: toStorageStr(cashAfterReversal), version: { increment: 1 } },
    });

    await tx.cashLedgerEntry.create({
      data: {
        entryRef: generateRef("LEDGER"),
        walletId: wallet.id,
        userId: orig.userId,
        currency: orig.currency,
        entryType: ledgerType,
        amount: toStorageStr(cashDelta),
        balanceBefore: toStorageStr(cashBefore),
        balanceAfter: toStorageStr(cashAfterReversal),
        referenceId: correction.id,
        referenceType: "TransactionCorrection",
        description: `Reversal of ${orig.transactionRef} (${correction.correctionRef}): ${input.reason.trim()}`,
        createdById: actor.id,
      },
    });

    // Recompute holding from remaining POSTED transactions
    let holdingAfter;
    try {
      holdingAfter = await recomputeHoldingFromPostedTransactions(tx, orig.userId, orig.stockId);
    } catch (err) {
      if (err instanceof InsufficientHoldingsError && !input.replacement) {
        throw new InsufficientHoldingsError(
          `Cannot reverse ${orig.transactionRef}: subsequent SELL transactions depend on those shares. Reverse subsequent SELLs first.`
        );
      }
      if (err instanceof InsufficientHoldingsError && input.replacement) {
        // Replacement might restore shares; temporarily set holding to zero and validate after replacement
        holdingAfter = null;
      } else {
        throw err;
      }
    }

    let replacementTxn = null;
    if (input.replacement) {
      if (holdingAfter === null) {
        // Reset holding so replacement can run, then replay all posted transactions chronologically
        await tx.holding.updateMany({
          where: { userId: orig.userId, stockId: orig.stockId },
          data: { quantity: "0", averageCostPrice: "0", totalCostBasis: "0", realizedPnl: "0" },
        });
      }
      replacementTxn = await executeTradeInTx(
        tx,
        actor,
        {
          ...input.replacement,
          userId: orig.userId,
        },
        meta
      );
      holdingAfter = await recomputeHoldingFromPostedTransactions(tx, orig.userId, orig.stockId);
    }

    const updatedWallet = await tx.wallet.findUniqueOrThrow({ where: { id: wallet.id } });
    const snapshotAfter = {
      status: TransactionStatus.REVERSED,
      cashBalance: updatedWallet.cashBalance.toString(),
      holding: holdingAfter,
      replacementTransactionRef: replacementTxn?.transactionRef ?? null,
    };

    const finalizedCorrection = await tx.transactionCorrection.update({
      where: { id: correction.id },
      data: {
        replacementTransactionId: replacementTxn?.id ?? null,
        snapshotAfter,
      },
    });

    await recordAuditLog(tx, {
      actorUserId: actor.id,
      affectedUserId: orig.userId,
      eventType: "TRANSACTION_CORRECTED",
      entityType: "TransactionCorrection",
      entityId: finalizedCorrection.id,
      previousValue: snapshotBefore,
      newValue: snapshotAfter,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        correctionRef: finalizedCorrection.correctionRef,
        correctionType,
        reason: finalizedCorrection.reason,
        originalTransactionId: orig.id,
        replacementTransactionId: replacementTxn?.id ?? null,
      },
    });

    return {
      correction: finalizedCorrection,
      originalTransactionId: orig.id,
      replacementTransaction: replacementTxn,
    };
  });
}

export async function listTransactions(
  actor: AuthUser,
  filters?: {
    userId?: string;
    stockId?: string;
    market?: Market;
    type?: TransactionType;
    status?: TransactionStatus;
    search?: string;
    limit?: number;
  }
) {
  const canViewAll = hasPermission(actor, PERMISSIONS.TRANSACTIONS_VIEW_ALL);
  if (!canViewAll) {
    assertPermission(actor, PERMISSIONS.TRANSACTIONS_VIEW_OWN);
  }

  const targetUserId = canViewAll ? filters?.userId : actor.id;
  if (!canViewAll && filters?.userId && filters.userId !== actor.id) {
    assertCanViewUserPortfolio(actor, filters.userId);
  }

  return prisma.transaction.findMany({
    where: {
      ...(targetUserId ? { userId: targetUserId } : {}),
      ...(filters?.stockId ? { stockId: filters.stockId } : {}),
      ...(filters?.market ? { market: filters.market } : {}),
      ...(filters?.type ? { type: filters.type } : {}),
      ...(filters?.status ? { status: filters.status } : {}),
      ...(filters?.search
        ? {
            OR: [
              { transactionRef: { contains: filters.search, mode: "insensitive" } },
              { stock: { symbol: { contains: filters.search, mode: "insensitive" } } },
              { stock: { name: { contains: filters.search, mode: "insensitive" } } },
              { user: { fullName: { contains: filters.search, mode: "insensitive" } } },
              { user: { username: { contains: filters.search, mode: "insensitive" } } },
            ],
          }
        : {}),
    },
    orderBy: [{ transactionDate: "desc" }, { createdAt: "desc" }],
    take: filters?.limit ?? 200,
    include: {
      user: { select: { id: true, username: true, fullName: true } },
      createdBy: { select: { id: true, username: true, fullName: true } },
      stock: { include: { exchange: true } },
      correctionsAsOriginal: {
        include: {
          createdBy: { select: { id: true, username: true, fullName: true } },
          replacementTransaction: { select: { id: true, transactionRef: true } },
        },
      },
    },
  });
}

export interface BulkHistoricalRowInput {
  userId: string;
  market: Market;
  exchangeCode: ExchangeCode;
  symbol: string;
  stockName?: string;
  quantity: string;
  buyPrice: string;
  buyCharges: string;
  buyDate: string;
  sellPrice: string;
  sellCharges: string;
  sellDate: string;
  targetPrice: string;
  stopLossPrice: string;
  notes: string;
}

export interface BulkHistoricalTradesInput {
  settlementMode: "WALLET_CASH" | "ARCHIVE_NO_CASH";
  rows: BulkHistoricalRowInput[];
}

export async function recordBulkHistoricalSquaredOffTrades(
  actor: AuthUser,
  input: BulkHistoricalTradesInput,
  meta: RequestMeta
) {
  if (!input.rows.length) {
    throw new ValidationError("At least one historical closed trade row is required");
  }

  for (let i = 0; i < input.rows.length; i++) {
    assertCanTradeForUser(actor, input.rows[i].userId);
  }

  return prisma.$transaction(async (tx) => {
    const createdPairs: Array<{
      rowIndex: number;
      symbol: string;
      currency: Currency;
      buyRef: string;
      sellRef: string;
      realizedPnl: string;
    }> = [];

    for (let i = 0; i < input.rows.length; i++) {
      const row = input.rows[i];
      const rowNum = i + 1;
      const currency = validateMarketExchange(row.market, row.exchangeCode);

      const qty = roundQty(row.quantity);
      const buyPrice = roundPrice(row.buyPrice);
      const buyCharges = roundMoney(row.buyCharges ?? "0", 4);
      const sellPrice = roundPrice(row.sellPrice);
      const sellCharges = roundMoney(row.sellCharges ?? "0", 4);
      const targetDec = roundPrice(row.targetPrice);
      const slDec = roundPrice(row.stopLossPrice);

      if (
        qty.lte(ZERO) ||
        buyPrice.lte(ZERO) ||
        sellPrice.lte(ZERO) ||
        buyCharges.lt(ZERO) ||
        sellCharges.lt(ZERO) ||
        targetDec.lte(ZERO) ||
        slDec.lte(ZERO)
      ) {
        throw new ValidationError(`Row ${rowNum} (${row.symbol}): invalid numeric values`);
      }

      const bDate = new Date(row.buyDate);
      const sDate = new Date(row.sellDate);
      if (Number.isNaN(bDate.getTime()) || Number.isNaN(sDate.getTime()) || sDate < bDate) {
        throw new ValidationError(
          `Row ${rowNum} (${row.symbol}): sellDate must be valid and >= buyDate`
        );
      }

      const targetUser = await tx.user.findUnique({ where: { id: row.userId } });
      if (!targetUser || !targetUser.isActive) {
        throw new NotFoundError(`Row ${rowNum}: target user not found or inactive`);
      }

      const wallet = await lockWalletForUpdate(tx, row.userId, currency);
      const stock = await resolveOrCreateStock(tx, {
        symbol: row.symbol,
        stockName: row.stockName,
        market: row.market,
        exchangeCode: row.exchangeCode,
      });
      const holding = await lockOrCreateHolding(tx, {
        userId: row.userId,
        walletId: wallet.id,
        stockId: stock.id,
        market: row.market,
        currency,
      });

      const buyGross = roundMoney(mul(qty, buyPrice), 4);
      const buyNet = roundMoney(add(buyGross, buyCharges), 4);
      const buyAvgCost = roundPrice(div(buyNet, qty));

      const sellGross = roundMoney(mul(qty, sellPrice), 4);
      const sellNet = roundMoney(sub(sellGross, sellCharges), 4);
      if (sellNet.lt(ZERO)) {
        throw new ValidationError(
          `Row ${rowNum} (${row.symbol}): sell charges exceed gross proceeds`
        );
      }

      const realizedPnl = roundMoney(sub(sellNet, buyNet), 4);
      const notePrefix =
        input.settlementMode === "WALLET_CASH"
          ? "[Historical Closed]"
          : "[Historical Archive - No Cash Impact]";

      let cashStart = ZERO;
      let cashAfterBuy = ZERO;
      let cashAfterSell = ZERO;

      if (input.settlementMode === "WALLET_CASH") {
        cashStart = d(wallet.cashBalance);
        if (buyNet.gt(cashStart)) {
          throw new InsufficientFundsError(
            `Row ${rowNum} (${stock.yahooSymbol}): insufficient ${currency} cash (${toStorageStr(
              cashStart,
              2
            )}) to fund historical buy (${toStorageStr(
              buyNet,
              2
            )}). Switch to Historical Archive mode if cash was settled outside the pool.`
          );
        }
        cashAfterBuy = roundMoney(sub(cashStart, buyNet), 4);
        cashAfterSell = roundMoney(add(cashAfterBuy, sellNet), 4);

        await tx.wallet.update({
          where: { id: wallet.id },
          data: { cashBalance: toStorageStr(cashAfterSell), version: { increment: 2 } },
        });
      }

      const buyTxn = await tx.transaction.create({
        data: {
          transactionRef: generateRef(`BUY-${currency}`),
          userId: row.userId,
          createdById: actor.id,
          walletId: wallet.id,
          stockId: stock.id,
          market: row.market,
          currency,
          type: TransactionType.BUY,
          status: TransactionStatus.POSTED,
          quantity: toStorageStr(qty, 6),
          pricePerShare: toStorageStr(buyPrice, 6),
          grossAmount: toStorageStr(buyGross, 4),
          charges: toStorageStr(buyCharges, 4),
          netAmount: toStorageStr(buyNet, 4),
          avgCostAfter: toStorageStr(buyAvgCost, 6),
          targetPrice: toStorageStr(targetDec, 6),
          stopLossPrice: toStorageStr(slDec, 6),
          transactionDate: bDate,
          notes: `${notePrefix} ${row.notes.trim()}`,
        },
      });

      const sellTxn = await tx.transaction.create({
        data: {
          transactionRef: generateRef(`SELL-${currency}`),
          userId: row.userId,
          createdById: actor.id,
          walletId: wallet.id,
          stockId: stock.id,
          market: row.market,
          currency,
          type: TransactionType.SELL,
          status: TransactionStatus.POSTED,
          quantity: toStorageStr(qty, 6),
          pricePerShare: toStorageStr(sellPrice, 6),
          grossAmount: toStorageStr(sellGross, 4),
          charges: toStorageStr(sellCharges, 4),
          netAmount: toStorageStr(sellNet, 4),
          costBasisUsed: toStorageStr(buyNet, 4),
          realizedPnl: toStorageStr(realizedPnl, 4),
          avgCostAfter: toStorageStr(holding.averageCostPrice, 6),
          transactionDate: sDate,
          notes: `${notePrefix} ${row.notes.trim()}`,
        },
      });

      if (input.settlementMode === "WALLET_CASH") {
        await tx.cashLedgerEntry.createMany({
          data: [
            {
              entryRef: generateRef("LEDGER"),
              walletId: wallet.id,
              userId: row.userId,
              currency,
              entryType: CashLedgerEntryType.BUY_DEBIT,
              amount: toStorageStr(buyNet.negated()),
              balanceBefore: toStorageStr(cashStart),
              balanceAfter: toStorageStr(cashAfterBuy),
              referenceId: buyTxn.id,
              referenceType: "Transaction",
              description: `Historical BUY ${toStorageStr(qty, 4)} ${stock.yahooSymbol} (${buyTxn.transactionRef})`,
              createdById: actor.id,
            },
            {
              entryRef: generateRef("LEDGER"),
              walletId: wallet.id,
              userId: row.userId,
              currency,
              entryType: CashLedgerEntryType.SELL_CREDIT,
              amount: toStorageStr(sellNet),
              balanceBefore: toStorageStr(cashAfterBuy),
              balanceAfter: toStorageStr(cashAfterSell),
              referenceId: sellTxn.id,
              referenceType: "Transaction",
              description: `Historical SELL ${toStorageStr(qty, 4)} ${stock.yahooSymbol} (${sellTxn.transactionRef})`,
              createdById: actor.id,
            },
          ],
        });
      }

      await tx.holding.update({
        where: { id: holding.id },
        data: {
          realizedPnl: toStorageStr(roundMoney(add(holding.realizedPnl, realizedPnl), 4), 4),
        },
      });

      createdPairs.push({
        rowIndex: rowNum,
        symbol: stock.yahooSymbol,
        currency,
        buyRef: buyTxn.transactionRef,
        sellRef: sellTxn.transactionRef,
        realizedPnl: toStorageStr(realizedPnl, 2),
      });
    }

    await recordAuditLog(tx, {
      actorUserId: actor.id,
      eventType: "BULK_HISTORICAL_SQUARED_OFF_IMPORT",
      entityType: "Transaction",
      newValue: {
        settlementMode: input.settlementMode,
        count: createdPairs.length,
        pairs: createdPairs,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return {
      importedCount: createdPairs.length,
      settlementMode: input.settlementMode,
      pairs: createdPairs,
    };
  });
}
