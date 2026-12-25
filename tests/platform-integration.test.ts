import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { Currency, ExchangeCode, Market, RoleCode, TransactionType } from "@prisma/client";
import { prisma } from "@/lib/db";
import { AuthUser, computeEffectivePermissions, PERMISSIONS } from "@/lib/rbac";
import { PERMISSION_DEFINITIONS, ROLE_PERMISSION_MATRIX } from "@/lib/rbac";
import { createUserAccount, updateUserAccount } from "@/services/users";
import {
  createWithdrawalRequest,
  getUserWallets,
  recordDeposit,
  reviewWithdrawalRequest,
} from "@/services/wallets";
import {
  correctOrReverseTransaction,
  listTransactions,
  recordBulkHistoricalSquaredOffTrades,
  recordStockTransaction,
} from "@/services/transactions";
import { getUserPortfolio } from "@/services/portfolio";
import {
  listTrackedStockQuotes,
  refreshMarketQuotes,
  setMarketDataProvider,
  updateManualMarketQuotes,
} from "@/services/market-data";
import { setManualUsdInrRate } from "@/services/fx";
import {
  addToGlobalWatchlist,
  listGlobalWatchlist,
  removeFromGlobalWatchlist,
} from "@/services/watchlist";
import {
  addPositionComment,
  listOpenPositionsForCollaboration,
  updatePositionTargets,
} from "@/services/positions";
import { NextRequest } from "next/server";
import { requireAuth, SESSION_COOKIE_NAME } from "@/lib/auth";
import {
  ConflictError,
  ForbiddenError,
  InsufficientFundsError,
  UnauthorizedError,
  ValidationError,
} from "@/lib/errors";

const TEST_META = { ipAddress: "127.0.0.1", userAgent: "vitest-runner" };

function buildAuthUser(
  id: string,
  username: string,
  fullName: string,
  role: RoleCode
): AuthUser {
  return {
    id,
    username,
    email: `${username}@test.internal`,
    fullName,
    isActive: true,
    mustResetPassword: false,
    roles: [role],
    permissions: computeEffectivePermissions([role]),
    sessionId: `sess-${id}`,
  };
}

let superAdmin: AuthUser;
let globalEditor: AuthUser;
let localA: AuthUser;
let localB: AuthUser;
let viewer: AuthUser;

describe("Platform Integration: RBAC, Accounting, Market Data, Concurrency & Security", () => {
  beforeAll(async () => {
    // Clean test database tables in dependency-safe order
    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        "AuditLog",
        "CashLedgerEntry",
        "TransactionCorrection",
        "Transaction",
        "Holding",
        "MarketQuote",
        "Stock",
        "Exchange",
        "Deposit",
        "WithdrawalRequest",
        "BalanceAdjustment",
        "Wallet",
        "Session",
        "UserPermission",
        "UserRole",
        "RolePermission",
        "Permission",
        "Role",
        "FXRate",
        "PlatformSetting",
        "LoginAttempt",
        "User"
      RESTART IDENTITY CASCADE;
    `);

    // Initialize roles, permissions, and exchanges
    for (const r of [
      RoleCode.SUPER_ADMIN,
      RoleCode.GLOBAL_EDITOR,
      RoleCode.LOCAL_EDITOR,
      RoleCode.VIEWER,
    ]) {
      await prisma.role.create({
        data: { code: r, name: r, description: r, isSystem: true },
      });
    }

    for (const p of PERMISSION_DEFINITIONS) {
      await prisma.permission.create({ data: p });
    }

    for (const [roleCode, codes] of Object.entries(ROLE_PERMISSION_MATRIX)) {
      const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode as RoleCode } });
      for (const code of codes) {
        const perm = await prisma.permission.findUniqueOrThrow({ where: { code } });
        await prisma.rolePermission.create({
          data: { roleId: role.id, permissionId: perm.id },
        });
      }
    }

    await prisma.exchange.createMany({
      data: [
        { code: ExchangeCode.NSE, name: "NSE", market: Market.INDIA, currency: Currency.INR, yahooSuffix: ".NS" },
        { code: ExchangeCode.BSE, name: "BSE", market: Market.INDIA, currency: Currency.INR, yahooSuffix: ".BO" },
        { code: ExchangeCode.NYSE, name: "NYSE", market: Market.US, currency: Currency.USD, yahooSuffix: "" },
        { code: ExchangeCode.NASDAQ, name: "NASDAQ", market: Market.US, currency: Currency.USD, yahooSuffix: "" },
      ],
    });

    // Bootstrap first Super Admin
    const adminRole = await prisma.role.findUniqueOrThrow({ where: { code: RoleCode.SUPER_ADMIN } });
    const adminRec = await prisma.user.create({
      data: {
        username: "test_superadmin",
        fullName: "Test Super Admin",
        passwordHash: "hashed",
        isActive: true,
      },
    });
    await prisma.userRole.create({ data: { userId: adminRec.id, roleId: adminRole.id } });
    await prisma.wallet.createMany({
      data: [
        { userId: adminRec.id, market: Market.INDIA, currency: Currency.INR },
        { userId: adminRec.id, market: Market.US, currency: Currency.USD },
      ],
    });
    superAdmin = buildAuthUser(adminRec.id, adminRec.username, adminRec.fullName, RoleCode.SUPER_ADMIN);

    const geRec = await createUserAccount(
      superAdmin,
      {
        username: "test_globaleditor",
        fullName: "Test Global Editor",
        password: "Password@123",
        role: RoleCode.GLOBAL_EDITOR,
      },
      TEST_META
    );
    globalEditor = buildAuthUser(geRec.id, geRec.username, geRec.fullName, RoleCode.GLOBAL_EDITOR);

    const laRec = await createUserAccount(
      superAdmin,
      {
        username: "test_local_a",
        fullName: "Test Local A",
        password: "Password@123",
        role: RoleCode.LOCAL_EDITOR,
      },
      TEST_META
    );
    localA = buildAuthUser(laRec.id, laRec.username, laRec.fullName, RoleCode.LOCAL_EDITOR);

    const lbRec = await createUserAccount(
      superAdmin,
      {
        username: "test_local_b",
        fullName: "Test Local B",
        password: "Password@123",
        role: RoleCode.LOCAL_EDITOR,
      },
      TEST_META
    );
    localB = buildAuthUser(lbRec.id, lbRec.username, lbRec.fullName, RoleCode.LOCAL_EDITOR);

    const vRec = await createUserAccount(
      superAdmin,
      {
        username: "test_viewer",
        fullName: "Test Viewer",
        password: "Password@123",
        role: RoleCode.VIEWER,
      },
      TEST_META
    );
    viewer = buildAuthUser(vRec.id, vRec.username, vRec.fullName, RoleCode.VIEWER);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("blocks unauthenticated and tampered-cookie access via requireAuth", async () => {
    const unauthReq = new NextRequest("http://localhost:3000/api/users");
    await expect(requireAuth(unauthReq)).rejects.toThrow(UnauthorizedError);

    const tamperedReq = new NextRequest("http://localhost:3000/api/users", {
      headers: { cookie: `${SESSION_COOKIE_NAME}=invalid.tampered.jwt` },
    });
    await expect(requireAuth(tamperedReq)).rejects.toThrow(UnauthorizedError);
  });

  it("enforces RBAC: Viewer cannot buy/sell, Local Editor cannot access/modify another user, only Super Admin assigns roles", async () => {
    // Viewer cannot record buy
    await expect(
      recordStockTransaction(
        viewer,
        {
          userId: localA.id,
          type: TransactionType.BUY,
          market: Market.INDIA,
          exchangeCode: ExchangeCode.NSE,
          symbol: "RELIANCE",
          quantity: "10",
          pricePerShare: "1000",
          charges: "0",
          targetPrice: "1200",
          stopLossPrice: "900",
          notes: "Viewer should be blocked",
          transactionDate: new Date().toISOString(),
        },
        TEST_META
      )
    ).rejects.toThrow(ForbiddenError);

    // Local Editor A cannot view or modify Local Editor B's portfolio or wallets (IDOR prevention)
    await expect(getUserPortfolio(localA, localB.id)).rejects.toThrow(ForbiddenError);
    await expect(getUserWallets(localA, localB.id)).rejects.toThrow(ForbiddenError);
    await expect(
      recordDeposit(
        localA,
        {
          userId: localB.id,
          currency: Currency.INR,
          amount: "5000",
          depositDate: new Date().toISOString(),
        },
        TEST_META
      )
    ).rejects.toThrow(ForbiddenError);

    // Non-Super-Admin cannot assign roles or modify Super Admin
    await expect(
      updateUserAccount(globalEditor, localA.id, { role: RoleCode.SUPER_ADMIN }, TEST_META)
    ).rejects.toThrow(ForbiddenError);
    await expect(
      updateUserAccount(globalEditor, superAdmin.id, { isActive: false }, TEST_META)
    ).rejects.toThrow(ForbiddenError);
  });

  it("keeps INR and USD wallets completely independent across deposits and trades", async () => {
    await recordDeposit(
      localA,
      {
        currency: Currency.INR,
        amount: "100000",
        depositDate: new Date().toISOString(),
        referenceNumber: "INR-DEP-1",
      },
      TEST_META
    );

    await recordDeposit(
      localA,
      {
        currency: Currency.USD,
        amount: "2000",
        depositDate: new Date().toISOString(),
        referenceNumber: "USD-DEP-1",
      },
      TEST_META
    );

    // BUY without required Target, Stop Loss, and Comment is rejected
    await expect(
      recordStockTransaction(
        localA,
        {
          userId: localA.id,
          type: TransactionType.BUY,
          market: Market.INDIA,
          exchangeCode: ExchangeCode.NSE,
          symbol: "INFY",
          quantity: "5",
          pricePerShare: "1500",
          charges: "0",
          transactionDate: "2026-11-01T10:00:00Z",
        },
        TEST_META
      )
    ).rejects.toThrow(ValidationError);

    // Indian BUY deducts INR only; USD remains 2000.00
    await recordStockTransaction(
      localA,
      {
        userId: localA.id,
        type: TransactionType.BUY,
        market: Market.INDIA,
        exchangeCode: ExchangeCode.NSE,
        symbol: "INFY",
        stockName: "Infosys Ltd",
        quantity: "20",
        pricePerShare: "1500",
        charges: "100",
        targetPrice: "1850",
        stopLossPrice: "1380",
        notes: "Strong digital deal pipeline & margin stability",
        transactionDate: "2026-11-01T10:00:00Z",
      },
      TEST_META
    );

    let walletsA = await getUserWallets(localA, localA.id);
    const inrW1 = walletsA.wallets.find((w) => w.currency === Currency.INR)!;
    const usdW1 = walletsA.wallets.find((w) => w.currency === Currency.USD)!;
    expect(inrW1.cashBalance.toString()).toBe("69900"); // 100000 - (20*1500 + 100)
    expect(usdW1.cashBalance.toString()).toBe("2000");

    // Global Editor records a US BUY for Local A; INR remains 69900
    const buyUsd = await recordStockTransaction(
      globalEditor,
      {
        userId: localA.id,
        type: TransactionType.BUY,
        market: Market.US,
        exchangeCode: ExchangeCode.NASDAQ,
        symbol: "AAPL",
        stockName: "Apple Inc.",
        quantity: "5",
        pricePerShare: "200",
        charges: "10",
        targetPrice: "260",
        stopLossPrice: "185",
        notes: "Services margin expansion",
        transactionDate: "2026-11-02T15:00:00Z",
      },
      TEST_META
    );

    walletsA = await getUserWallets(localA, localA.id);
    expect(walletsA.wallets.find((w) => w.currency === Currency.INR)!.cashBalance.toString()).toBe(
      "69900"
    );
    expect(walletsA.wallets.find((w) => w.currency === Currency.USD)!.cashBalance.toString()).toBe(
      "990"
    ); // 2000 - (5*200 + 10)

    // Partial US SELL: sell 2 AAPL @ 240 - 4 charges = 476 net proceeds
    // Cost basis = 2 * (1010/5 = 202) = 404 => Realized P&L = 72
    const sellUsd = await recordStockTransaction(
      localA,
      {
        userId: localA.id,
        type: TransactionType.SELL,
        market: Market.US,
        exchangeCode: ExchangeCode.NASDAQ,
        symbol: "AAPL",
        quantity: "2",
        pricePerShare: "240",
        charges: "4",
        transactionDate: "2026-11-10T15:00:00Z",
      },
      TEST_META
    );
    expect(sellUsd.realizedPnl?.toString()).toBe("72");

    const portfolioA = await getUserPortfolio(localA, localA.id);
    expect(portfolioA.usSummary.availableCash).toBe("1466.00"); // 990 + 476
    expect(portfolioA.usSummary.realizedPnl).toBe("72.00");

    // Verify reversal of SELL restores cash & holding cleanly and preserves audit trail
    await correctOrReverseTransaction(
      globalEditor,
      sellUsd.id,
      { reason: "Correction test: revert partial AAPL sale" },
      TEST_META
    );

    const portfolioAfterRev = await getUserPortfolio(localA, localA.id);
    expect(portfolioAfterRev.usSummary.availableCash).toBe("990.00");
    expect(portfolioAfterRev.usSummary.realizedPnl).toBe("0.00");
    const aaplHolding = portfolioAfterRev.holdings.find((h) => h.symbol === "AAPL")!;
    expect(Number(aaplHolding.quantity)).toBe(5);
    expect(buyUsd.status).toBe("POSTED");
  });

  it("prevents duplicate requests via idempotency keys and blocks unauthorized withdrawal approvals", async () => {
    const key = "idem-deposit-unique-001";
    await recordDeposit(
      localB,
      {
        currency: Currency.INR,
        amount: "20000",
        depositDate: new Date().toISOString(),
        idempotencyKey: key,
      },
      TEST_META
    );

    await expect(
      recordDeposit(
        localB,
        {
          currency: Currency.INR,
          amount: "20000",
          depositDate: new Date().toISOString(),
          idempotencyKey: key,
        },
        TEST_META
      )
    ).rejects.toThrow(ConflictError);

    const wReq = await createWithdrawalRequest(
      localB,
      {
        currency: Currency.INR,
        amount: "12000",
        reason: "Bank transfer withdrawal test",
      },
      TEST_META
    );

    // Global Editor CANNOT approve withdrawals
    await expect(
      reviewWithdrawalRequest(globalEditor, wReq.id, "APPROVED", "Unauthorized attempt", TEST_META)
    ).rejects.toThrow(ForbiddenError);

    // Concurrent Super Admin approvals: one succeeds, the second sees already APPROVED (ConflictError)
    const [r1, r2] = await Promise.allSettled([
      reviewWithdrawalRequest(superAdmin, wReq.id, "APPROVED", "Approved 1", TEST_META),
      reviewWithdrawalRequest(superAdmin, wReq.id, "APPROVED", "Approved 2", TEST_META),
    ]);

    const fulfilled = [r1, r2].filter((r) => r.status === "fulfilled");
    const rejected = [r1, r2].filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    // Wallet must only be deducted ONCE: 20000 - 12000 = 8000
    const walletsB = await getUserWallets(localB, localB.id);
    expect(walletsB.wallets.find((w) => w.currency === Currency.INR)!.cashBalance.toString()).toBe(
      "8000"
    );
  });

  it("handles concurrent buy transactions atomically without negative wallet balance", async () => {
    // localB currently has 8000 INR. Two concurrent 5000 INR buys -> only 1 can succeed!
    const [b1, b2] = await Promise.allSettled([
      recordStockTransaction(
        localB,
        {
          userId: localB.id,
          type: TransactionType.BUY,
          market: Market.INDIA,
          exchangeCode: ExchangeCode.NSE,
          symbol: "TCS",
          quantity: "1",
          pricePerShare: "5000",
          charges: "0",
          targetPrice: "5600",
          stopLossPrice: "4700",
          notes: "Concurrent buy test 1",
          transactionDate: new Date().toISOString(),
        },
        TEST_META
      ),
      recordStockTransaction(
        localB,
        {
          userId: localB.id,
          type: TransactionType.BUY,
          market: Market.INDIA,
          exchangeCode: ExchangeCode.NSE,
          symbol: "TCS",
          quantity: "1",
          pricePerShare: "5000",
          charges: "0",
          targetPrice: "5600",
          stopLossPrice: "4700",
          notes: "Concurrent buy test 2",
          transactionDate: new Date().toISOString(),
        },
        TEST_META
      ),
    ]);

    const successes = [b1, b2].filter((r) => r.status === "fulfilled");
    const failures = [b1, b2].filter((r) => r.status === "rejected");
    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(1);
    if (failures[0].status === "rejected") {
      expect(failures[0].reason).toBeInstanceOf(InsufficientFundsError);
    }

    const walletsB = await getUserWallets(localB, localB.id);
    expect(walletsB.wallets.find((w) => w.currency === Currency.INR)!.cashBalance.toString()).toBe(
      "3000"
    );
  });

  it("updates unrealized P&L on market refresh, retains stale quotes on failure, and applies FX rate to consolidated reporting", async () => {
    // Mock provider returns fresh prices for INFY.NS & AAPL
    setMarketDataProvider({
      name: "MOCK_YAHOO",
      async fetchQuotes(symbols) {
        const quotes = new Map();
        const errors = new Map();
        for (const s of symbols) {
          if (s === "INFY.NS") {
            quotes.set(s, {
              symbol: s,
              price: "1800.00",
              source: "MOCK_YAHOO",
              marketTimestamp: new Date(),
            });
          } else if (s === "AAPL") {
            quotes.set(s, {
              symbol: s,
              price: "250.00",
              source: "MOCK_YAHOO",
              marketTimestamp: new Date(),
            });
          } else {
            errors.set(s, "Simulated upstream error");
          }
        }
        return { quotes, errors };
      },
      async fetchUsdInrRate() {
        return { rate: "86.00", timestamp: new Date(), source: "MOCK_YAHOO" };
      },
    });

    await refreshMarketQuotes(superAdmin, { force: true }, TEST_META);
    await setManualUsdInrRate(superAdmin, "86.00", "Test reporting FX rate", TEST_META);

    const p1 = await getUserPortfolio(localA, localA.id);
    const infy = p1.holdings.find((h) => h.symbol === "INFY")!;
    // INFY cost: 20 * 1500 + 100 = 30,100 (avg 1505). LTP = 1800 => Market Val = 36,000 => Unrealized P&L = 5,900
    expect(infy.currentLtp).toBe("1800.00");
    expect(infy.unrealizedPnl).toBe("5900.00");
    expect(p1.consolidated.fx.rate).toBe("86.0000");

    // Now simulate Yahoo outage -> INFY.NS must retain 1800.00 and mark isStale=true (never zero!)
    setMarketDataProvider({
      name: "MOCK_YAHOO_DOWN",
      async fetchQuotes(symbols) {
        const quotes = new Map();
        const errors = new Map();
        for (const s of symbols) errors.set(s, "Network timeout");
        return { quotes, errors };
      },
      async fetchUsdInrRate() {
        return null;
      },
    });

    const res2 = await refreshMarketQuotes(superAdmin, { force: true }, TEST_META);
    expect(res2.failedCount).toBeGreaterThan(0);

    const p2 = await getUserPortfolio(localA, localA.id);
    const infyAfterOutage = p2.holdings.find((h) => h.symbol === "INFY")!;
    expect(infyAfterOutage.currentLtp).toBe("1800.00");
    expect(infyAfterOutage.ltpIsStale).toBe(true);
  });

  it("enforces append-only AuditLog and CashLedgerEntry immutability at PostgreSQL level", async () => {
    const anyLog = await prisma.auditLog.findFirstOrThrow();
    await expect(
      prisma.$executeRawUnsafe(`DELETE FROM "AuditLog" WHERE id = '${anyLog.id}'`)
    ).rejects.toThrow();

    const anyLedger = await prisma.cashLedgerEntry.findFirstOrThrow();
    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE "CashLedgerEntry" SET "amount" = 999999 WHERE id = '${anyLedger.id}'`
      )
    ).rejects.toThrow();

    // Verify CashLedgerEntry sum equals Wallet.cashBalance for every wallet
    const wallets = await prisma.wallet.findMany();
    for (const w of wallets) {
      const agg = await prisma.cashLedgerEntry.aggregate({
        where: { walletId: w.id },
        _sum: { amount: true },
      });
      const sum = agg._sum.amount?.toString() ?? "0";
      expect(Number(sum)).toBeCloseTo(Number(w.cashBalance.toString()), 4);
    }
  });

  it("supports global Watchlist add/remove and collaborative Open Position SL comments", async () => {
    // Viewer cannot add to watchlist
    await expect(
      addToGlobalWatchlist(
        viewer,
        {
          market: Market.US,
          exchangeCode: ExchangeCode.NASDAQ,
          symbol: "MSFT",
          targetPrice: "500",
          stopLossPrice: "420",
          comment: "Viewer attempt",
        },
        TEST_META
      )
    ).rejects.toThrow(ForbiddenError);

    // Local A adds MSFT to global watchlist; Viewer & Local B can see it globally
    const wlItem = await addToGlobalWatchlist(
      localA,
      {
        market: Market.US,
        exchangeCode: ExchangeCode.NASDAQ,
        symbol: "MSFT",
        stockName: "Microsoft Corp",
        targetPrice: "500",
        stopLossPrice: "420",
        comment: "Cloud growth breakout watch",
      },
      TEST_META
    );

    const visibleToViewer = await listGlobalWatchlist(viewer);
    expect(visibleToViewer.some((w) => w.symbol === "MSFT")).toBe(true);

    // Local B can remove from global watchlist
    await removeFromGlobalWatchlist(localB, wlItem.id, TEST_META);
    const afterRemove = await listGlobalWatchlist(viewer);
    expect(afterRemove.some((w) => w.id === wlItem.id)).toBe(false);

    // Open position collaborative commenting & SL revision
    const openPositions = await listOpenPositionsForCollaboration(localB);
    const infyPos = openPositions.find((p) => p.userId === localA.id && p.symbol === "INFY")!;
    expect(infyPos).toBeDefined();

    // Local B posts SL revision suggestion on Local A's open position
    const comment = await addPositionComment(
      localB,
      infyPos.holdingId,
      {
        comment: "Trail SL up to 1490 to protect gains",
        suggestedTarget: "1900",
        suggestedStopLoss: "1490",
      },
      TEST_META
    );

    // Local B CANNOT directly mutate Local A's Target/SL
    await expect(
      updatePositionTargets(
        localB,
        infyPos.holdingId,
        { targetPrice: "1900", stopLossPrice: "1490", commentId: comment.id },
        TEST_META
      )
    ).rejects.toThrow(ForbiddenError);

    // Local A CAN apply Local B's suggested SL/Target
    const revised = await updatePositionTargets(
      localA,
      infyPos.holdingId,
      { targetPrice: "1900", stopLossPrice: "1490", commentId: comment.id },
      TEST_META
    );
    expect(revised.stopLossPrice?.toString()).toBe("1490");
  });

  it("filters transactions by stockId and supports atomic bulk historical squared-off uploads", async () => {
    // 1. Filter transactions by stockId
    const portfolioA = await getUserPortfolio(localA, localA.id);
    const aapl = portfolioA.holdings.find((h) => h.symbol === "AAPL")!;
    const aaplTxns = await listTransactions(localA, { stockId: aapl.stockId });
    expect(aaplTxns.length).toBeGreaterThanOrEqual(2);
    expect(aaplTxns.every((t) => t.stockId === aapl.stockId)).toBe(true);

    // 2. Bulk upload historical squared-off positions in ARCHIVE_NO_CASH mode (does not touch cash)
    const walletsBefore = await getUserWallets(localA, localA.id);
    const inrBefore = walletsBefore.wallets.find((w) => w.currency === Currency.INR)!.cashBalance.toString();

    const archiveRes = await recordBulkHistoricalSquaredOffTrades(
      localA,
      {
        settlementMode: "ARCHIVE_NO_CASH",
        rows: [
          {
            userId: localA.id,
            market: Market.INDIA,
            exchangeCode: ExchangeCode.NSE,
            symbol: "SBIN",
            quantity: "10",
            buyPrice: "700",
            buyCharges: "20",
            buyDate: "2026-01-10T09:30:00Z",
            sellPrice: "820",
            sellCharges: "25",
            sellDate: "2026-03-15T15:00:00Z",
            targetPrice: "850",
            stopLossPrice: "660",
            notes: "PSU banking swing trade",
          },
        ],
      },
      TEST_META
    );

    expect(archiveRes.importedCount).toBe(1);
    // Buy net = 7020, Sell net = 8175 -> Realized P&L = +1155.00
    expect(archiveRes.pairs[0].realizedPnl).toBe("1155.00");

    const walletsAfterArchive = await getUserWallets(localA, localA.id);
    expect(
      walletsAfterArchive.wallets.find((w) => w.currency === Currency.INR)!.cashBalance.toString()
    ).toBe(inrBefore);

    // 3. Bulk upload in WALLET_CASH mode updates wallet cash & CashLedgerEntry cleanly
    const cashRes = await recordBulkHistoricalSquaredOffTrades(
      localA,
      {
        settlementMode: "WALLET_CASH",
        rows: [
          {
            userId: localA.id,
            market: Market.INDIA,
            exchangeCode: ExchangeCode.NSE,
            symbol: "ITC",
            quantity: "20",
            buyPrice: "400",
            buyCharges: "10",
            buyDate: "2026-02-01T09:30:00Z",
            sellPrice: "450",
            sellCharges: "10",
            sellDate: "2026-04-01T15:00:00Z",
            targetPrice: "460",
            stopLossPrice: "380",
            notes: "FMCG value trade",
          },
        ],
      },
      TEST_META
    );
    // Buy net = 8010, Sell net = 8990 -> Realized P&L = +980.00
    expect(cashRes.pairs[0].realizedPnl).toBe("980.00");

    const walletsAfterCash = await getUserWallets(localA, localA.id);
    const inrAfterCash = walletsAfterCash.wallets
      .find((w) => w.currency === Currency.INR)!
      .cashBalance.toString();
    expect(Number(inrAfterCash)).toBe(Number(inrBefore) + 980);

    // 4. Local A cannot bulk-upload into Local B's account (RBAC)
    await expect(
      recordBulkHistoricalSquaredOffTrades(
        localA,
        {
          settlementMode: "ARCHIVE_NO_CASH",
          rows: [
            {
              userId: localB.id,
              market: Market.INDIA,
              exchangeCode: ExchangeCode.NSE,
              symbol: "ITC",
              quantity: "1",
              buyPrice: "400",
              buyCharges: "0",
              buyDate: "2026-02-01T09:30:00Z",
              sellPrice: "420",
              sellCharges: "0",
              sellDate: "2026-03-01T15:00:00Z",
              targetPrice: "440",
              stopLossPrice: "380",
              notes: "Unauthorized cross-user upload",
            },
          ],
        },
        TEST_META
      )
    ).rejects.toThrow(ForbiddenError);
  });

  it("supports audited manual LTP backup overrides and blocks Viewer from overriding quotes", async () => {
    const tracked = await listTrackedStockQuotes(localA);
    const infy = tracked.find((q) => q.symbol === "INFY")!;
    expect(infy).toBeDefined();

    // Viewer cannot manually override LTP
    await expect(
      updateManualMarketQuotes(viewer, [{ stockId: infy.stockId, price: "1999.00" }], TEST_META)
    ).rejects.toThrow(ForbiddenError);

    // Super Admin or Editor can post manual LTP backup
    const res = await updateManualMarketQuotes(
      localA,
      [{ stockId: infy.stockId, price: "1925.50" }],
      TEST_META
    );
    expect(res.updatedCount).toBe(1);

    const portfolioA = await getUserPortfolio(localA, localA.id);
    const infyUpdated = portfolioA.holdings.find((h) => h.symbol === "INFY")!;
    expect(infyUpdated.currentLtp).toBe("1925.50");
    expect(infyUpdated.ltpSource).toBe("MANUAL_ENTRY");
    expect(infyUpdated.ltpIsStale).toBe(false);
  });
});
