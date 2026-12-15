import {
  CashLedgerEntryType,
  Currency,
  ExchangeCode,
  FXSource,
  Market,
  PrismaClient,
  RoleCode,
  TransactionStatus,
  TransactionType,
  WithdrawalStatus,
} from "@prisma/client";
import bcrypt from "bcryptjs";
import { PERMISSION_DEFINITIONS, ROLE_PERMISSION_MATRIX } from "../src/lib/rbac";
import { YahooFinanceProvider } from "../src/services/market-data/yahoo-provider";

const prisma = new PrismaClient();

async function syncYahooQuotesForAllStocks() {
  const provider = new YahooFinanceProvider();
  const stocks = await prisma.stock.findMany();
  if (stocks.length === 0) return;
  const { quotes } = await provider.fetchQuotes(stocks.map((s) => s.yahooSymbol));
  const now = new Date();
  for (const stock of stocks) {
    const q = quotes.get(stock.yahooSymbol.toUpperCase());
    if (!q) continue;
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
      },
      update: {
        price: q.price,
        previousClose: q.previousClose ?? null,
        source: q.source,
        marketTimestamp: q.marketTimestamp ?? null,
        fetchedAt: now,
        isStale: false,
      },
    });
  }
}

async function main() {
  console.log("Seeding Meridian Pool Terminal development database...");

  // 1. Seed Roles
  const roleDefs: Array<{ code: RoleCode; name: string; description: string }> = [
    {
      code: RoleCode.SUPER_ADMIN,
      name: "Super Admin",
      description:
        "Full system control: user lifecycle, role assignment, withdrawal approval, balance adjustments, settings, and all portfolios.",
    },
    {
      code: RoleCode.GLOBAL_EDITOR,
      name: "Global Editor",
      description:
        "Pool manager: view all users/portfolios, record buy/sell transactions and auditable corrections across users.",
    },
    {
      code: RoleCode.LOCAL_EDITOR,
      name: "Local Editor",
      description:
        "Individual participant: manage own INR/USD wallets, record own trades, and submit withdrawal requests.",
    },
    {
      code: RoleCode.VIEWER,
      name: "Viewer",
      description:
        "Read-only auditor/observer: view global and individual portfolios, holdings, P&L, and reports.",
    },
  ];

  const rolesMap = new Map<RoleCode, string>();
  for (const r of roleDefs) {
    const upserted = await prisma.role.upsert({
      where: { code: r.code },
      create: { code: r.code, name: r.name, description: r.description, isSystem: true },
      update: { name: r.name, description: r.description },
    });
    rolesMap.set(r.code, upserted.id);
  }

  // 2. Seed Permissions & RolePermission matrix
  const permMap = new Map<string, string>();
  for (const p of PERMISSION_DEFINITIONS) {
    const upserted = await prisma.permission.upsert({
      where: { code: p.code },
      create: {
        code: p.code,
        name: p.name,
        description: p.description,
        category: p.category,
      },
      update: { name: p.name, description: p.description, category: p.category },
    });
    permMap.set(p.code, upserted.id);
  }

  for (const [roleCode, permCodes] of Object.entries(ROLE_PERMISSION_MATRIX) as Array<
    [RoleCode, string[]]
  >) {
    const roleId = rolesMap.get(roleCode)!;
    for (const code of permCodes) {
      const permissionId = permMap.get(code)!;
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId, permissionId } },
        create: { roleId, permissionId },
        update: {},
      });
    }
  }

  // 3. Seed Exchanges
  const exchanges = [
    { code: ExchangeCode.NSE, name: "National Stock Exchange of India", market: Market.INDIA, currency: Currency.INR, yahooSuffix: ".NS" },
    { code: ExchangeCode.BSE, name: "Bombay Stock Exchange", market: Market.INDIA, currency: Currency.INR, yahooSuffix: ".BO" },
    { code: ExchangeCode.NYSE, name: "New York Stock Exchange", market: Market.US, currency: Currency.USD, yahooSuffix: "" },
    { code: ExchangeCode.NASDAQ, name: "NASDAQ Stock Market", market: Market.US, currency: Currency.USD, yahooSuffix: "" },
  ];

  const exchangeMap = new Map<ExchangeCode, string>();
  for (const ex of exchanges) {
    const upserted = await prisma.exchange.upsert({
      where: { code: ex.code },
      create: ex,
      update: { name: ex.name, yahooSuffix: ex.yahooSuffix },
    });
    exchangeMap.set(ex.code, upserted.id);
  }

  // Check if demo users already exist
  const existingAdmin = await prisma.user.findUnique({ where: { username: "superadmin" } });
  if (existingAdmin) {
    console.log("Demo users already exist. Syncing live Yahoo Finance quotes and watchlist/position defaults...");
    await prisma.marketQuote.deleteMany({ where: { source: "SEED_BASELINE" } });
    await syncYahooQuotesForAllStocks();

    // Backfill default Target/SL/Rationale on existing open holdings if missing
    const holdingsWithoutSl = await prisma.holding.findMany({
      where: { quantity: { gt: 0 }, OR: [{ targetPrice: null }, { stopLossPrice: null }] },
    });
    for (const h of holdingsWithoutSl) {
      const avg = Number(h.averageCostPrice);
      await prisma.holding.update({
        where: { id: h.id },
        data: {
          targetPrice: (avg * 1.18).toFixed(2),
          stopLossPrice: (avg * 0.92).toFixed(2),
          rationale: h.rationale ?? "Core pool position (backfilled target & stop loss)",
        },
      });
    }

    const watchlistCount = await prisma.watchlistItem.count();
    if (watchlistCount === 0) {
      const msftStock = await prisma.stock.findFirst({ where: { symbol: "MSFT" } });
      const relianceStock = await prisma.stock.findFirst({ where: { symbol: "RELIANCE" } });
      const globalEd = await prisma.user.findUnique({ where: { username: "globaleditor" } });
      const actorId = globalEd?.id ?? existingAdmin.id;
      if (msftStock) {
        await prisma.watchlistItem.create({
          data: {
            stockId: msftStock.id,
            addedById: actorId,
            targetPrice: "495.00",
            stopLossPrice: "410.00",
            comment: "Enterprise AI & Azure cloud margin expansion; watch pullback near 20-DMA",
          },
        });
      }
      if (relianceStock) {
        await prisma.watchlistItem.create({
          data: {
            stockId: relianceStock.id,
            addedById: existingAdmin.id,
            targetPrice: "1480.00",
            stopLossPrice: "1210.00",
            comment: "Retail & telecom ARPU inflection catalyst over next 2 quarters",
          },
        });
      }
    }

    const commentCount = await prisma.positionComment.count();
    if (commentCount === 0) {
      const anyHolding = await prisma.holding.findFirst({ where: { quantity: { gt: 0 } } });
      const globalEd = await prisma.user.findUnique({ where: { username: "globaleditor" } });
      if (anyHolding && globalEd) {
        await prisma.positionComment.create({
          data: {
            holdingId: anyHolding.id,
            authorId: globalEd.id,
            comment: "Suggest trailing stop loss higher to lock in upside cushion ahead of earnings.",
            suggestedTarget: (Number(anyHolding.averageCostPrice) * 1.22).toFixed(2),
            suggestedStopLoss: (Number(anyHolding.averageCostPrice) * 0.96).toFixed(2),
          },
        });
      }
    }
    return;
  }

  // 4. Seed Demo Users (Development Only)
  const demoUsers = [
    {
      username: "superadmin",
      fullName: "Arjun Mehta (Demo Super Admin)",
      email: "superadmin@meridianpool.internal",
      password: "Password@123",
      role: RoleCode.SUPER_ADMIN,
      notes: "DEMO ACCOUNT — Super Administrator",
    },
    {
      username: "globaleditor",
      fullName: "Priya Nair (Demo Global Editor)",
      email: "globaleditor@meridianpool.internal",
      password: "Password@123",
      role: RoleCode.GLOBAL_EDITOR,
      notes: "DEMO ACCOUNT — Pool Portfolio Manager",
    },
    {
      username: "local_rohan",
      fullName: "Rohan Sharma (Demo Local Editor)",
      email: "rohan@meridianpool.internal",
      password: "Password@123",
      role: RoleCode.LOCAL_EDITOR,
      notes: "DEMO ACCOUNT — Pool Member (India + US)",
    },
    {
      username: "local_ananya",
      fullName: "Ananya Kapoor (Demo Local Editor)",
      email: "ananya@meridianpool.internal",
      password: "Password@123",
      role: RoleCode.LOCAL_EDITOR,
      notes: "DEMO ACCOUNT — Pool Member (India + US)",
    },
    {
      username: "viewer",
      fullName: "Vikram Iyer (Demo Viewer)",
      email: "viewer@meridianpool.internal",
      password: "Password@123",
      role: RoleCode.VIEWER,
      notes: "DEMO ACCOUNT — Read-Only Auditor",
    },
  ];

  const userMap = new Map<string, { id: string; inrWalletId: string; usdWalletId: string }>();

  for (const u of demoUsers) {
    const passwordHash = await bcrypt.hash(u.password, 12);
    const created = await prisma.user.create({
      data: {
        username: u.username,
        fullName: u.fullName,
        email: u.email,
        passwordHash,
        isActive: true,
        mustResetPassword: false,
        notes: u.notes,
      },
    });

    await prisma.userRole.create({
      data: {
        userId: created.id,
        roleId: rolesMap.get(u.role)!,
      },
    });

    const inrWallet = await prisma.wallet.create({
      data: { userId: created.id, market: Market.INDIA, currency: Currency.INR },
    });
    const usdWallet = await prisma.wallet.create({
      data: { userId: created.id, market: Market.US, currency: Currency.USD },
    });

    userMap.set(u.username, {
      id: created.id,
      inrWalletId: inrWallet.id,
      usdWalletId: usdWallet.id,
    });
  }

  const adminId = userMap.get("superadmin")!.id;
  const rohan = userMap.get("local_rohan")!;
  const ananya = userMap.get("local_ananya")!;

  // 5. Seed Initial FX Rate & Platform Settings
  await prisma.fXRate.create({
    data: {
      baseCurrency: Currency.USD,
      quoteCurrency: Currency.INR,
      rate: "85.500000",
      source: FXSource.SEED,
      isActive: true,
      effectiveAt: new Date(),
      createdById: adminId,
      notes: "Initial development reporting FX rate (1 USD = 85.50 INR)",
    },
  });

  await prisma.platformSetting.createMany({
    data: [
      {
        key: "CONSOLIDATED_REPORTING_CURRENCY",
        value: "INR",
        description: "Base reporting currency for consolidated multi-market valuation",
        updatedById: adminId,
      },
      {
        key: "MARKET_QUOTE_DISCLAIMER",
        value: "Market quotes are sourced via Yahoo Finance (unofficial/delayed) and are for valuation tracking only.",
        description: "Disclosure shown alongside LTP figures",
        updatedById: adminId,
      },
    ],
  });

  // 6. Seed Stocks & Market Quotes
  const reliance = await prisma.stock.create({
    data: {
      symbol: "RELIANCE",
      yahooSymbol: "RELIANCE.NS",
      name: "Reliance Industries Ltd",
      market: Market.INDIA,
      currency: Currency.INR,
      exchangeId: exchangeMap.get(ExchangeCode.NSE)!,
    },
  });
  const tcs = await prisma.stock.create({
    data: {
      symbol: "TCS",
      yahooSymbol: "TCS.NS",
      name: "Tata Consultancy Services Ltd",
      market: Market.INDIA,
      currency: Currency.INR,
      exchangeId: exchangeMap.get(ExchangeCode.NSE)!,
    },
  });
  const hdfc = await prisma.stock.create({
    data: {
      symbol: "HDFCBANK",
      yahooSymbol: "HDFCBANK.NS",
      name: "HDFC Bank Ltd",
      market: Market.INDIA,
      currency: Currency.INR,
      exchangeId: exchangeMap.get(ExchangeCode.NSE)!,
    },
  });
  const aapl = await prisma.stock.create({
    data: {
      symbol: "AAPL",
      yahooSymbol: "AAPL",
      name: "Apple Inc.",
      market: Market.US,
      currency: Currency.USD,
      exchangeId: exchangeMap.get(ExchangeCode.NASDAQ)!,
    },
  });
  const msft = await prisma.stock.create({
    data: {
      symbol: "MSFT",
      yahooSymbol: "MSFT",
      name: "Microsoft Corporation",
      market: Market.US,
      currency: Currency.USD,
      exchangeId: exchangeMap.get(ExchangeCode.NASDAQ)!,
    },
  });
  const nvda = await prisma.stock.create({
    data: {
      symbol: "NVDA",
      yahooSymbol: "NVDA",
      name: "NVIDIA Corporation",
      market: Market.US,
      currency: Currency.USD,
      exchangeId: exchangeMap.get(ExchangeCode.NASDAQ)!,
    },
  });

  // Fetch live Yahoo Finance quotes (never seed dummy/static baseline prices)
  await syncYahooQuotesForAllStocks();

  // 7. Seed Sample Deposits, Trades & Holdings (reconciled ledger!)
  // Rohan INR: Deposit 250,000 -> Buy 50 RELIANCE @ 1200 + 100 charges = 60,100 -> Buy 20 TCS @ 4000 + 80 charges = 80,080
  // Cash left = 250,000 - 60,100 - 80,080 = 109,820.00
  const depRohanInr = await prisma.deposit.create({
    data: {
      transactionRef: "DEP-INR-SEED-001",
      walletId: rohan.inrWalletId,
      userId: rohan.id,
      createdById: rohan.id,
      amount: "250000.0000",
      currency: Currency.INR,
      depositDate: new Date("2026-11-01T09:30:00Z"),
      referenceNumber: "NEFT-8839201",
      notes: "Initial INR pool capital contribution",
    },
  });
  await prisma.cashLedgerEntry.create({
    data: {
      entryRef: "LEDGER-SEED-001",
      walletId: rohan.inrWalletId,
      userId: rohan.id,
      currency: Currency.INR,
      entryType: CashLedgerEntryType.DEPOSIT,
      amount: "250000.0000",
      balanceBefore: "0.0000",
      balanceAfter: "250000.0000",
      referenceId: depRohanInr.id,
      referenceType: "Deposit",
      description: "Seed Deposit DEP-INR-SEED-001",
      createdById: rohan.id,
    },
  });

  const buyRel = await prisma.transaction.create({
    data: {
      transactionRef: "BUY-INR-SEED-001",
      userId: rohan.id,
      createdById: rohan.id,
      walletId: rohan.inrWalletId,
      stockId: reliance.id,
      market: Market.INDIA,
      currency: Currency.INR,
      type: TransactionType.BUY,
      status: TransactionStatus.POSTED,
      quantity: "50.000000",
      pricePerShare: "1200.000000",
      grossAmount: "60000.0000",
      charges: "100.0000",
      netAmount: "60100.0000",
      avgCostAfter: "1202.000000",
      transactionDate: new Date("2026-11-05T10:15:00Z"),
      notes: "Core Nifty energy allocation",
    },
  });
  await prisma.cashLedgerEntry.create({
    data: {
      entryRef: "LEDGER-SEED-002",
      walletId: rohan.inrWalletId,
      userId: rohan.id,
      currency: Currency.INR,
      entryType: CashLedgerEntryType.BUY_DEBIT,
      amount: "-60100.0000",
      balanceBefore: "250000.0000",
      balanceAfter: "189900.0000",
      referenceId: buyRel.id,
      referenceType: "Transaction",
      description: "BUY 50 RELIANCE.NS @ 1200.00",
      createdById: rohan.id,
    },
  });
  await prisma.holding.create({
    data: {
      userId: rohan.id,
      walletId: rohan.inrWalletId,
      stockId: reliance.id,
      market: Market.INDIA,
      currency: Currency.INR,
      quantity: "50.000000",
      averageCostPrice: "1202.000000",
      totalCostBasis: "60100.0000",
      realizedPnl: "0.0000",
    },
  });

  const buyTcs = await prisma.transaction.create({
    data: {
      transactionRef: "BUY-INR-SEED-002",
      userId: rohan.id,
      createdById: rohan.id,
      walletId: rohan.inrWalletId,
      stockId: tcs.id,
      market: Market.INDIA,
      currency: Currency.INR,
      type: TransactionType.BUY,
      status: TransactionStatus.POSTED,
      quantity: "20.000000",
      pricePerShare: "4000.000000",
      grossAmount: "80000.0000",
      charges: "80.0000",
      netAmount: "80080.0000",
      avgCostAfter: "4004.000000",
      transactionDate: new Date("2026-11-12T11:00:00Z"),
      notes: "IT services allocation",
    },
  });
  await prisma.cashLedgerEntry.create({
    data: {
      entryRef: "LEDGER-SEED-003",
      walletId: rohan.inrWalletId,
      userId: rohan.id,
      currency: Currency.INR,
      entryType: CashLedgerEntryType.BUY_DEBIT,
      amount: "-80080.0000",
      balanceBefore: "189900.0000",
      balanceAfter: "109820.0000",
      referenceId: buyTcs.id,
      referenceType: "Transaction",
      description: "BUY 20 TCS.NS @ 4000.00",
      createdById: rohan.id,
    },
  });
  await prisma.holding.create({
    data: {
      userId: rohan.id,
      walletId: rohan.inrWalletId,
      stockId: tcs.id,
      market: Market.INDIA,
      currency: Currency.INR,
      quantity: "20.000000",
      averageCostPrice: "4004.000000",
      totalCostBasis: "80080.0000",
      realizedPnl: "0.0000",
    },
  });
  await prisma.wallet.update({
    where: { id: rohan.inrWalletId },
    data: { cashBalance: "109820.0000", totalDeposited: "250000.0000" },
  });

  // Rohan USD: Deposit $5,000 -> Buy 10 AAPL @ $210 + $5 charges = $2,105 -> Sell 4 AAPL @ $235 - $3 charges = $937 (costBasis = 4 * 210.50 = 842, realizedPnl = +95)
  // Cash left = 5000 - 2105 + 937 = 3832.00
  const depRohanUsd = await prisma.deposit.create({
    data: {
      transactionRef: "DEP-USD-SEED-001",
      walletId: rohan.usdWalletId,
      userId: rohan.id,
      createdById: rohan.id,
      amount: "5000.0000",
      currency: Currency.USD,
      depositDate: new Date("2026-11-02T14:30:00Z"),
      referenceNumber: "LRS-WIRE-4412",
      notes: "Initial US market capital",
    },
  });
  await prisma.cashLedgerEntry.create({
    data: {
      entryRef: "LEDGER-SEED-004",
      walletId: rohan.usdWalletId,
      userId: rohan.id,
      currency: Currency.USD,
      entryType: CashLedgerEntryType.DEPOSIT,
      amount: "5000.0000",
      balanceBefore: "0.0000",
      balanceAfter: "5000.0000",
      referenceId: depRohanUsd.id,
      referenceType: "Deposit",
      description: "Seed Deposit DEP-USD-SEED-001",
      createdById: rohan.id,
    },
  });

  const buyAapl = await prisma.transaction.create({
    data: {
      transactionRef: "BUY-USD-SEED-001",
      userId: rohan.id,
      createdById: rohan.id,
      walletId: rohan.usdWalletId,
      stockId: aapl.id,
      market: Market.US,
      currency: Currency.USD,
      type: TransactionType.BUY,
      status: TransactionStatus.POSTED,
      quantity: "10.000000",
      pricePerShare: "210.000000",
      grossAmount: "2100.0000",
      charges: "5.0000",
      netAmount: "2105.0000",
      avgCostAfter: "210.500000",
      transactionDate: new Date("2026-11-06T15:00:00Z"),
      notes: "US mega-cap tech entry",
    },
  });
  await prisma.cashLedgerEntry.create({
    data: {
      entryRef: "LEDGER-SEED-005",
      walletId: rohan.usdWalletId,
      userId: rohan.id,
      currency: Currency.USD,
      entryType: CashLedgerEntryType.BUY_DEBIT,
      amount: "-2105.0000",
      balanceBefore: "5000.0000",
      balanceAfter: "2895.0000",
      referenceId: buyAapl.id,
      referenceType: "Transaction",
      description: "BUY 10 AAPL @ 210.00",
      createdById: rohan.id,
    },
  });

  const sellAapl = await prisma.transaction.create({
    data: {
      transactionRef: "SELL-USD-SEED-001",
      userId: rohan.id,
      createdById: rohan.id,
      walletId: rohan.usdWalletId,
      stockId: aapl.id,
      market: Market.US,
      currency: Currency.USD,
      type: TransactionType.SELL,
      status: TransactionStatus.POSTED,
      quantity: "4.000000",
      pricePerShare: "235.000000",
      grossAmount: "940.0000",
      charges: "3.0000",
      netAmount: "937.0000",
      costBasisUsed: "842.0000",
      realizedPnl: "95.0000",
      avgCostAfter: "210.500000",
      transactionDate: new Date("2026-11-28T16:30:00Z"),
      notes: "Partial profit booking on AAPL",
    },
  });
  await prisma.cashLedgerEntry.create({
    data: {
      entryRef: "LEDGER-SEED-006",
      walletId: rohan.usdWalletId,
      userId: rohan.id,
      currency: Currency.USD,
      entryType: CashLedgerEntryType.SELL_CREDIT,
      amount: "937.0000",
      balanceBefore: "2895.0000",
      balanceAfter: "3832.0000",
      referenceId: sellAapl.id,
      referenceType: "Transaction",
      description: "SELL 4 AAPL @ 235.00",
      createdById: rohan.id,
    },
  });
  await prisma.holding.create({
    data: {
      userId: rohan.id,
      walletId: rohan.usdWalletId,
      stockId: aapl.id,
      market: Market.US,
      currency: Currency.USD,
      quantity: "6.000000",
      averageCostPrice: "210.500000",
      totalCostBasis: "1263.0000",
      realizedPnl: "95.0000",
    },
  });
  await prisma.wallet.update({
    where: { id: rohan.usdWalletId },
    data: { cashBalance: "3832.0000", totalDeposited: "5000.0000" },
  });

  // Ananya INR: Deposit 150,000 -> Buy 40 HDFCBANK @ 1800 + 50 charges = 72,050 -> Cash = 77,950
  const depAnanyaInr = await prisma.deposit.create({
    data: {
      transactionRef: "DEP-INR-SEED-002",
      walletId: ananya.inrWalletId,
      userId: ananya.id,
      createdById: ananya.id,
      amount: "150000.0000",
      currency: Currency.INR,
      depositDate: new Date("2026-11-03T10:00:00Z"),
      referenceNumber: "IMPS-220193",
      notes: "Initial INR deposit",
    },
  });
  await prisma.cashLedgerEntry.create({
    data: {
      entryRef: "LEDGER-SEED-007",
      walletId: ananya.inrWalletId,
      userId: ananya.id,
      currency: Currency.INR,
      entryType: CashLedgerEntryType.DEPOSIT,
      amount: "150000.0000",
      balanceBefore: "0.0000",
      balanceAfter: "150000.0000",
      referenceId: depAnanyaInr.id,
      referenceType: "Deposit",
      description: "Seed Deposit DEP-INR-SEED-002",
      createdById: ananya.id,
    },
  });
  const buyHdfc = await prisma.transaction.create({
    data: {
      transactionRef: "BUY-INR-SEED-003",
      userId: ananya.id,
      createdById: userMap.get("globaleditor")!.id,
      walletId: ananya.inrWalletId,
      stockId: hdfc.id,
      market: Market.INDIA,
      currency: Currency.INR,
      type: TransactionType.BUY,
      status: TransactionStatus.POSTED,
      quantity: "40.000000",
      pricePerShare: "1800.000000",
      grossAmount: "72000.0000",
      charges: "50.0000",
      netAmount: "72050.0000",
      avgCostAfter: "1801.250000",
      transactionDate: new Date("2026-11-18T11:30:00Z"),
      notes: "Private banking allocation recorded by Global Editor",
    },
  });
  await prisma.cashLedgerEntry.create({
    data: {
      entryRef: "LEDGER-SEED-008",
      walletId: ananya.inrWalletId,
      userId: ananya.id,
      currency: Currency.INR,
      entryType: CashLedgerEntryType.BUY_DEBIT,
      amount: "-72050.0000",
      balanceBefore: "150000.0000",
      balanceAfter: "77950.0000",
      referenceId: buyHdfc.id,
      referenceType: "Transaction",
      description: "BUY 40 HDFCBANK.NS @ 1800.00",
      createdById: userMap.get("globaleditor")!.id,
    },
  });
  await prisma.holding.create({
    data: {
      userId: ananya.id,
      walletId: ananya.inrWalletId,
      stockId: hdfc.id,
      market: Market.INDIA,
      currency: Currency.INR,
      quantity: "40.000000",
      averageCostPrice: "1801.250000",
      totalCostBasis: "72050.0000",
      realizedPnl: "0.0000",
    },
  });
  await prisma.wallet.update({
    where: { id: ananya.inrWalletId },
    data: { cashBalance: "77950.0000", totalDeposited: "150000.0000" },
  });

  // Ananya USD: Deposit $3,500 -> Buy 15 NVDA @ $120 + $4 = $1,804 -> Cash = $1,696
  const depAnanyaUsd = await prisma.deposit.create({
    data: {
      transactionRef: "DEP-USD-SEED-002",
      walletId: ananya.usdWalletId,
      userId: ananya.id,
      createdById: ananya.id,
      amount: "3500.0000",
      currency: Currency.USD,
      depositDate: new Date("2026-11-04T15:00:00Z"),
      referenceNumber: "LRS-WIRE-5501",
      notes: "Initial USD pool allocation",
    },
  });
  await prisma.cashLedgerEntry.create({
    data: {
      entryRef: "LEDGER-SEED-009",
      walletId: ananya.usdWalletId,
      userId: ananya.id,
      currency: Currency.USD,
      entryType: CashLedgerEntryType.DEPOSIT,
      amount: "3500.0000",
      balanceBefore: "0.0000",
      balanceAfter: "3500.0000",
      referenceId: depAnanyaUsd.id,
      referenceType: "Deposit",
      description: "Seed Deposit DEP-USD-SEED-002",
      createdById: ananya.id,
    },
  });
  const buyNvda = await prisma.transaction.create({
    data: {
      transactionRef: "BUY-USD-SEED-002",
      userId: ananya.id,
      createdById: ananya.id,
      walletId: ananya.usdWalletId,
      stockId: nvda.id,
      market: Market.US,
      currency: Currency.USD,
      type: TransactionType.BUY,
      status: TransactionStatus.POSTED,
      quantity: "15.000000",
      pricePerShare: "120.000000",
      grossAmount: "1800.0000",
      charges: "4.0000",
      netAmount: "1804.0000",
      avgCostAfter: "120.266667",
      transactionDate: new Date("2026-11-19T16:00:00Z"),
      notes: "AI semiconductor exposure",
    },
  });
  await prisma.cashLedgerEntry.create({
    data: {
      entryRef: "LEDGER-SEED-010",
      walletId: ananya.usdWalletId,
      userId: ananya.id,
      currency: Currency.USD,
      entryType: CashLedgerEntryType.BUY_DEBIT,
      amount: "-1804.0000",
      balanceBefore: "3500.0000",
      balanceAfter: "1696.0000",
      referenceId: buyNvda.id,
      referenceType: "Transaction",
      description: "BUY 15 NVDA @ 120.00",
      createdById: ananya.id,
    },
  });
  await prisma.holding.create({
    data: {
      userId: ananya.id,
      walletId: ananya.usdWalletId,
      stockId: nvda.id,
      market: Market.US,
      currency: Currency.USD,
      quantity: "15.000000",
      averageCostPrice: "120.266667",
      totalCostBasis: "1804.0000",
      realizedPnl: "0.0000",
    },
  });
  await prisma.wallet.update({
    where: { id: ananya.usdWalletId },
    data: { cashBalance: "1696.0000", totalDeposited: "3500.0000" },
  });

  // 8b. Backfill Target/SL/Rationale & seed Global Watchlist + Sample Position Comment
  const openHoldings = await prisma.holding.findMany({ where: { quantity: { gt: 0 } } });
  for (const h of openHoldings) {
    const avg = Number(h.averageCostPrice);
    await prisma.holding.update({
      where: { id: h.id },
      data: {
        targetPrice: (avg * 1.18).toFixed(2),
        stopLossPrice: (avg * 0.92).toFixed(2),
        rationale: "Initial core pool allocation with defined target and stop loss",
      },
    });
  }

  await prisma.watchlistItem.createMany({
    data: [
      {
        stockId: msft.id,
        addedById: userMap.get("globaleditor")!.id,
        targetPrice: "495.00",
        stopLossPrice: "410.00",
        comment: "Enterprise AI & Azure cloud margin expansion; watch pullback near 20-DMA",
      },
      {
        stockId: reliance.id,
        addedById: adminId,
        targetPrice: "1480.00",
        stopLossPrice: "1210.00",
        comment: "Retail & telecom ARPU inflection catalyst over next 2 quarters",
      },
    ],
  });

  if (openHoldings[0]) {
    await prisma.positionComment.create({
      data: {
        holdingId: openHoldings[0].id,
        authorId: userMap.get("globaleditor")!.id,
        comment: "Suggest trailing stop loss higher to lock in upside cushion ahead of earnings.",
        suggestedTarget: (Number(openHoldings[0].averageCostPrice) * 1.22).toFixed(2),
        suggestedStopLoss: (Number(openHoldings[0].averageCostPrice) * 0.96).toFixed(2),
      },
    });
  }

  // 8. Seed one Pending Withdrawal Request for Super Admin review workflow
  await prisma.withdrawalRequest.create({
    data: {
      requestRef: "WDR-INR-SEED-001",
      walletId: rohan.inrWalletId,
      userId: rohan.id,
      requestedById: rohan.id,
      amount: "15000.0000",
      currency: Currency.INR,
      reason: "Partial liquidity withdrawal to bank account",
      status: WithdrawalStatus.PENDING,
    },
  });

  await prisma.auditLog.create({
    data: {
      actorUserId: adminId,
      eventType: "SYSTEM_SEED_COMPLETED",
      entityType: "System",
      metadata: {
        message: "Development seed completed with demo users and sample transactions",
      },
    },
  });

  console.log("Seed completed successfully.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
