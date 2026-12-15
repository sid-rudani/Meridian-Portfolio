import {
  CashLedgerEntryType,
  Currency,
  Market,
  Prisma,
  WithdrawalStatus,
} from "@prisma/client";
import { prisma } from "@/lib/db";
import { add, d, roundMoney, sub, toStorageStr, ZERO } from "@/lib/decimal";
import { recordAuditLog } from "@/lib/audit";
import { RequestMeta } from "@/lib/auth";
import { generateRef } from "@/lib/refs";
import {
  ConflictError,
  InsufficientFundsError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import {
  assertCanDepositForUser,
  assertCanRequestWithdrawalForUser,
  assertCanViewUserPortfolio,
  assertPermission,
  AuthUser,
  hasPermission,
  PERMISSIONS,
} from "@/lib/rbac";

export function currencyToMarket(currency: Currency): Market {
  return currency === Currency.INR ? Market.INDIA : Market.US;
}

/** Lock wallet row inside an active Prisma transaction to prevent race conditions */
export async function lockWalletForUpdate(
  tx: Prisma.TransactionClient,
  userId: string,
  currency: Currency
) {
  const rows = await tx.$queryRaw<
    Array<{
      id: string;
      userId: string;
      market: Market;
      currency: Currency;
      cashBalance: Prisma.Decimal;
      totalDeposited: Prisma.Decimal;
      totalWithdrawn: Prisma.Decimal;
      version: number;
    }>
  >`SELECT "id", "userId", "market", "currency", "cashBalance", "totalDeposited", "totalWithdrawn", "version"
    FROM "Wallet"
    WHERE "userId" = ${userId} AND "currency" = ${currency}::"Currency"
    FOR UPDATE`;

  if (!rows || rows.length === 0) {
    throw new NotFoundError(`No ${currency} wallet found for user`);
  }
  return rows[0];
}

export async function getUserWallets(actor: AuthUser, targetUserId: string) {
  assertCanViewUserPortfolio(actor, targetUserId);

  const [wallets, deposits, withdrawals, ledger] = await Promise.all([
    prisma.wallet.findMany({
      where: { userId: targetUserId },
      orderBy: { currency: "asc" },
    }),
    prisma.deposit.findMany({
      where: { userId: targetUserId },
      orderBy: { depositDate: "desc" },
      take: 100,
      include: {
        createdBy: { select: { id: true, username: true, fullName: true } },
      },
    }),
    prisma.withdrawalRequest.findMany({
      where: { userId: targetUserId },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        requestedBy: { select: { id: true, username: true, fullName: true } },
        reviewedBy: { select: { id: true, username: true, fullName: true } },
      },
    }),
    prisma.cashLedgerEntry.findMany({
      where: { userId: targetUserId },
      orderBy: { createdAt: "desc" },
      take: 200,
      include: {
        createdBy: { select: { id: true, username: true, fullName: true } },
      },
    }),
  ]);

  return { wallets, deposits, withdrawals, ledger };
}

export interface DepositInput {
  userId?: string;
  currency: Currency;
  amount: string;
  depositDate: string;
  referenceNumber?: string;
  notes?: string;
  idempotencyKey?: string;
}

export async function recordDeposit(actor: AuthUser, input: DepositInput, meta: RequestMeta) {
  const targetUserId = input.userId ?? actor.id;
  assertCanDepositForUser(actor, targetUserId);

  const amountDec = roundMoney(input.amount, 4);
  if (amountDec.lte(ZERO)) {
    throw new ValidationError("Deposit amount must be greater than zero");
  }

  const parsedDate = new Date(input.depositDate);
  if (Number.isNaN(parsedDate.getTime())) {
    throw new ValidationError("Invalid deposit date");
  }

  if (input.idempotencyKey) {
    const existing = await prisma.deposit.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (existing) {
      throw new ConflictError("Duplicate deposit request ignored (idempotency key already used)");
    }
  }

  const targetUser = await prisma.user.findUnique({ where: { id: targetUserId } });
  if (!targetUser || !targetUser.isActive) {
    throw new NotFoundError("Target user account not found or inactive");
  }

  return prisma.$transaction(async (tx) => {
    const wallet = await lockWalletForUpdate(tx, targetUserId, input.currency);
    const balanceBefore = d(wallet.cashBalance);
    const balanceAfter = roundMoney(add(balanceBefore, amountDec), 4);
    const totalDepositedAfter = roundMoney(add(wallet.totalDeposited, amountDec), 4);

    const deposit = await tx.deposit.create({
      data: {
        transactionRef: generateRef(`DEP-${input.currency}`),
        idempotencyKey: input.idempotencyKey || null,
        walletId: wallet.id,
        userId: targetUserId,
        createdById: actor.id,
        amount: toStorageStr(amountDec),
        currency: input.currency,
        depositDate: parsedDate,
        referenceNumber: input.referenceNumber?.trim() || null,
        notes: input.notes?.trim() || null,
      },
    });

    await tx.wallet.update({
      where: { id: wallet.id },
      data: {
        cashBalance: toStorageStr(balanceAfter),
        totalDeposited: toStorageStr(totalDepositedAfter),
        version: { increment: 1 },
      },
    });

    await tx.cashLedgerEntry.create({
      data: {
        entryRef: generateRef("LEDGER"),
        walletId: wallet.id,
        userId: targetUserId,
        currency: input.currency,
        entryType: CashLedgerEntryType.DEPOSIT,
        amount: toStorageStr(amountDec),
        balanceBefore: toStorageStr(balanceBefore),
        balanceAfter: toStorageStr(balanceAfter),
        referenceId: deposit.id,
        referenceType: "Deposit",
        description: `Deposit ${deposit.transactionRef}${input.referenceNumber ? ` (Ref: ${input.referenceNumber})` : ""}`,
        createdById: actor.id,
      },
    });

    await recordAuditLog(tx, {
      actorUserId: actor.id,
      affectedUserId: targetUserId,
      eventType: "WALLET_DEPOSIT",
      entityType: "Deposit",
      entityId: deposit.id,
      previousValue: { cashBalance: toStorageStr(balanceBefore), currency: input.currency },
      newValue: {
        cashBalance: toStorageStr(balanceAfter),
        amount: toStorageStr(amountDec),
        currency: input.currency,
        transactionRef: deposit.transactionRef,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return deposit;
  });
}

export interface WithdrawalRequestInput {
  currency: Currency;
  amount: string;
  reason: string;
  idempotencyKey?: string;
}

export async function createWithdrawalRequest(
  actor: AuthUser,
  input: WithdrawalRequestInput,
  meta: RequestMeta
) {
  assertCanRequestWithdrawalForUser(actor, actor.id);

  const amountDec = roundMoney(input.amount, 4);
  if (amountDec.lte(ZERO)) {
    throw new ValidationError("Withdrawal amount must be greater than zero");
  }

  if (input.idempotencyKey) {
    const existing = await prisma.withdrawalRequest.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (existing) {
      throw new ConflictError("Duplicate withdrawal request ignored");
    }
  }

  return prisma.$transaction(async (tx) => {
    const wallet = await lockWalletForUpdate(tx, actor.id, input.currency);
    const available = d(wallet.cashBalance);

    // Also ensure pending withdrawal requests + new request don't exceed available cash
    const pendingAgg = await tx.withdrawalRequest.aggregate({
      where: {
        walletId: wallet.id,
        status: WithdrawalStatus.PENDING,
      },
      _sum: { amount: true },
    });
    const pendingTotal = pendingAgg._sum.amount ? d(pendingAgg._sum.amount) : ZERO;
    const effectiveAvailable = sub(available, pendingTotal);

    if (amountDec.gt(effectiveAvailable)) {
      throw new InsufficientFundsError(
        `Insufficient ${input.currency} balance. Available: ${toStorageStr(available, 2)}, Pending withdrawals: ${toStorageStr(pendingTotal, 2)}`
      );
    }

    const reqRecord = await tx.withdrawalRequest.create({
      data: {
        requestRef: generateRef(`WDR-${input.currency}`),
        idempotencyKey: input.idempotencyKey || null,
        walletId: wallet.id,
        userId: actor.id,
        requestedById: actor.id,
        amount: toStorageStr(amountDec),
        currency: input.currency,
        reason: input.reason.trim(),
        status: WithdrawalStatus.PENDING,
      },
    });

    await recordAuditLog(tx, {
      actorUserId: actor.id,
      affectedUserId: actor.id,
      eventType: "WITHDRAWAL_REQUESTED",
      entityType: "WithdrawalRequest",
      entityId: reqRecord.id,
      newValue: {
        requestRef: reqRecord.requestRef,
        amount: toStorageStr(amountDec),
        currency: input.currency,
        reason: reqRecord.reason,
        status: WithdrawalStatus.PENDING,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return reqRecord;
  });
}

export async function listWithdrawals(actor: AuthUser, status?: WithdrawalStatus) {
  const canViewAll = hasPermission(actor, PERMISSIONS.WITHDRAWALS_VIEW_ALL);
  if (!canViewAll && !hasPermission(actor, PERMISSIONS.WALLETS_VIEW_OWN)) {
    throw new ValidationError("Insufficient permissions to view withdrawals");
  }

  return prisma.withdrawalRequest.findMany({
    where: {
      ...(canViewAll ? {} : { userId: actor.id }),
      ...(status ? { status } : {}),
    },
    orderBy: [{ createdAt: "desc" }],
    include: {
      user: { select: { id: true, username: true, fullName: true } },
      requestedBy: { select: { id: true, username: true, fullName: true } },
      reviewedBy: { select: { id: true, username: true, fullName: true } },
      wallet: { select: { id: true, currency: true, cashBalance: true } },
    },
  });
}

export async function reviewWithdrawalRequest(
  actor: AuthUser,
  withdrawalId: string,
  decision: "APPROVED" | "REJECTED",
  reviewNotes: string | undefined,
  meta: RequestMeta
) {
  // STRICT: Only Super Admin (or explicit WITHDRAWALS_APPROVE) can approve/reject
  assertPermission(
    actor,
    PERMISSIONS.WITHDRAWALS_APPROVE,
    "Only Super Admin can approve or reject withdrawal requests"
  );

  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        requestRef: string;
        walletId: string;
        userId: string;
        amount: Prisma.Decimal;
        currency: Currency;
        status: WithdrawalStatus;
      }>
    >`SELECT "id", "requestRef", "walletId", "userId", "amount", "currency", "status"
      FROM "WithdrawalRequest"
      WHERE "id" = ${withdrawalId}
      FOR UPDATE`;

    if (!rows || rows.length === 0) {
      throw new NotFoundError("Withdrawal request not found");
    }

    const wReq = rows[0];
    if (wReq.status !== WithdrawalStatus.PENDING) {
      throw new ConflictError(`Withdrawal request ${wReq.requestRef} has already been ${wReq.status}`);
    }

    if (decision === "REJECTED") {
      const updated = await tx.withdrawalRequest.update({
        where: { id: wReq.id },
        data: {
          status: WithdrawalStatus.REJECTED,
          reviewedById: actor.id,
          reviewedAt: new Date(),
          reviewNotes: reviewNotes?.trim() || null,
        },
      });

      await recordAuditLog(tx, {
        actorUserId: actor.id,
        affectedUserId: wReq.userId,
        eventType: "WITHDRAWAL_REJECTED",
        entityType: "WithdrawalRequest",
        entityId: wReq.id,
        previousValue: { status: WithdrawalStatus.PENDING },
        newValue: {
          status: WithdrawalStatus.REJECTED,
          reviewNotes: updated.reviewNotes,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return updated;
    }

    // APPROVED: Lock wallet and deduct atomically
    const wallet = await lockWalletForUpdate(tx, wReq.userId, wReq.currency);
    const balanceBefore = d(wallet.cashBalance);
    const amountDec = d(wReq.amount);

    if (amountDec.gt(balanceBefore)) {
      throw new InsufficientFundsError(
        `Cannot approve withdrawal: wallet balance (${toStorageStr(balanceBefore, 2)} ${wReq.currency}) is less than requested (${toStorageStr(amountDec, 2)} ${wReq.currency})`
      );
    }

    const balanceAfter = roundMoney(sub(balanceBefore, amountDec), 4);
    const totalWithdrawnAfter = roundMoney(add(wallet.totalWithdrawn, amountDec), 4);

    await tx.wallet.update({
      where: { id: wallet.id },
      data: {
        cashBalance: toStorageStr(balanceAfter),
        totalWithdrawn: toStorageStr(totalWithdrawnAfter),
        version: { increment: 1 },
      },
    });

    const updated = await tx.withdrawalRequest.update({
      where: { id: wReq.id },
      data: {
        status: WithdrawalStatus.APPROVED,
        reviewedById: actor.id,
        reviewedAt: new Date(),
        reviewNotes: reviewNotes?.trim() || null,
      },
    });

    await tx.cashLedgerEntry.create({
      data: {
        entryRef: generateRef("LEDGER"),
        walletId: wallet.id,
        userId: wReq.userId,
        currency: wReq.currency,
        entryType: CashLedgerEntryType.WITHDRAWAL,
        amount: toStorageStr(amountDec.negated()),
        balanceBefore: toStorageStr(balanceBefore),
        balanceAfter: toStorageStr(balanceAfter),
        referenceId: wReq.id,
        referenceType: "WithdrawalRequest",
        description: `Approved withdrawal ${wReq.requestRef}`,
        createdById: actor.id,
      },
    });

    await recordAuditLog(tx, {
      actorUserId: actor.id,
      affectedUserId: wReq.userId,
      eventType: "WITHDRAWAL_APPROVED",
      entityType: "WithdrawalRequest",
      entityId: wReq.id,
      previousValue: {
        status: WithdrawalStatus.PENDING,
        cashBalance: toStorageStr(balanceBefore),
      },
      newValue: {
        status: WithdrawalStatus.APPROVED,
        cashBalance: toStorageStr(balanceAfter),
        amountDeducted: toStorageStr(amountDec),
        currency: wReq.currency,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return updated;
  });
}

export interface BalanceAdjustmentInput {
  userId: string;
  currency: Currency;
  amount: string;
  reason: string;
  idempotencyKey?: string;
}

export async function createBalanceAdjustment(
  actor: AuthUser,
  input: BalanceAdjustmentInput,
  meta: RequestMeta
) {
  assertPermission(
    actor,
    PERMISSIONS.WALLETS_ADJUST,
    "Only Super Admin can post auditable balance adjustments"
  );

  const amountDec = roundMoney(input.amount, 4);
  if (amountDec.isZero()) {
    throw new ValidationError("Adjustment amount cannot be zero");
  }

  if (input.idempotencyKey) {
    const existing = await prisma.balanceAdjustment.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (existing) {
      throw new ConflictError("Duplicate balance adjustment request ignored");
    }
  }

  return prisma.$transaction(async (tx) => {
    const wallet = await lockWalletForUpdate(tx, input.userId, input.currency);
    const balanceBefore = d(wallet.cashBalance);
    const balanceAfter = roundMoney(add(balanceBefore, amountDec), 4);

    if (balanceAfter.lt(ZERO)) {
      throw new InsufficientFundsError(
        `Adjustment would result in negative ${input.currency} wallet balance`
      );
    }

    const adj = await tx.balanceAdjustment.create({
      data: {
        adjustmentRef: generateRef(`ADJ-${input.currency}`),
        idempotencyKey: input.idempotencyKey || null,
        walletId: wallet.id,
        userId: input.userId,
        currency: input.currency,
        amount: toStorageStr(amountDec),
        reason: input.reason.trim(),
        createdById: actor.id,
      },
    });

    await tx.wallet.update({
      where: { id: wallet.id },
      data: {
        cashBalance: toStorageStr(balanceAfter),
        version: { increment: 1 },
      },
    });

    await tx.cashLedgerEntry.create({
      data: {
        entryRef: generateRef("LEDGER"),
        walletId: wallet.id,
        userId: input.userId,
        currency: input.currency,
        entryType: CashLedgerEntryType.BALANCE_ADJUSTMENT,
        amount: toStorageStr(amountDec),
        balanceBefore: toStorageStr(balanceBefore),
        balanceAfter: toStorageStr(balanceAfter),
        referenceId: adj.id,
        referenceType: "BalanceAdjustment",
        description: `Balance adjustment ${adj.adjustmentRef}: ${adj.reason}`,
        createdById: actor.id,
      },
    });

    await recordAuditLog(tx, {
      actorUserId: actor.id,
      affectedUserId: input.userId,
      eventType: "WALLET_BALANCE_ADJUSTED",
      entityType: "BalanceAdjustment",
      entityId: adj.id,
      previousValue: { cashBalance: toStorageStr(balanceBefore), currency: input.currency },
      newValue: {
        cashBalance: toStorageStr(balanceAfter),
        adjustmentAmount: toStorageStr(amountDec),
        reason: adj.reason,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return adj;
  });
}
