import ExcelJS from "exceljs";
import { assertCanViewUserPortfolio, assertPermission, AuthUser, hasPermission, PERMISSIONS } from "@/lib/rbac";
import { getGlobalDashboard, getUserPortfolio } from "./portfolio";
import { listTransactions } from "./transactions";

export type ReportType =
  | "individual"
  | "global"
  | "indian"
  | "us"
  | "consolidated"
  | "transactions";

export type ExportFormat = "csv" | "xlsx";

/** Prevent CSV / Excel formula injection (CWE-1236) */
function sanitizeSpreadsheetCell(val: unknown): string {
  const str = val === null || val === undefined ? "" : String(val);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

function escapeCsvField(val: unknown): string {
  const safe = sanitizeSpreadsheetCell(val);
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export async function generateReportData(
  actor: AuthUser,
  params: { reportType: ReportType; userId?: string }
): Promise<{
  title: string;
  filenameBase: string;
  headers: string[];
  rows: Array<Array<string | number>>;
  metaNotes: string[];
}> {
  assertPermission(actor, PERMISSIONS.REPORTS_EXPORT);

  const targetUserId = params.userId || actor.id;

  if (params.reportType === "global" || params.reportType === "consolidated") {
    assertPermission(actor, PERMISSIONS.REPORTS_VIEW_ALL);
    const global = await getGlobalDashboard(actor);

    if (params.reportType === "global") {
      return {
        title: "Global Pool User-Wise Portfolio Report",
        filenameBase: "global-pool-report",
        headers: [
          "User Name",
          "Username",
          "Status",
          "INR Cash",
          "INR Invested",
          "INR Holdings Value",
          "INR Realized P&L",
          "INR Unrealized P&L",
          "USD Cash",
          "USD Invested",
          "USD Holdings Value",
          "USD Realized P&L",
          "USD Unrealized P&L",
          "Consolidated Total (INR Eq.)",
          "Consolidated P&L (INR Eq.)",
        ],
        rows: global.userPortfolios.map((u) => [
          u.fullName,
          u.username,
          u.isActive ? "Active" : "Inactive",
          u.indian.availableCash,
          u.indian.investedValue,
          u.indian.currentHoldingsValue,
          u.indian.realizedPnl,
          u.indian.unrealizedPnl,
          u.us.availableCash,
          u.us.investedValue,
          u.us.currentHoldingsValue,
          u.us.realizedPnl,
          u.us.unrealizedPnl,
          u.consolidatedTotalInr,
          u.consolidatedPnlInr,
        ]),
        metaNotes: [
          `Reporting FX Rate: 1 USD = ${global.consolidated.fx.rate} INR (${global.consolidated.fx.source} as of ${global.consolidated.fx.effectiveAt})`,
          global.consolidated.fx.disclaimer,
        ],
      };
    }

    return {
      title: "Consolidated Global P&L Report (INR Reporting Equivalent)",
      filenameBase: "consolidated-pnl-report",
      headers: ["Metric", "Original INR", "Original USD", "USD in INR Eq.", "Consolidated INR Total"],
      rows: [
        [
          "Available Wallet Cash",
          global.consolidated.inrCash,
          global.usSummary.availableCash,
          global.consolidated.usdCashInrEquivalent,
          global.consolidated.totalCashInrEquivalent,
        ],
        [
          "Holdings Market Value",
          global.consolidated.inrHoldingsValue,
          global.usSummary.currentHoldingsValue,
          global.consolidated.usdHoldingsInrEquivalent,
          global.consolidated.totalHoldingsInrEquivalent,
        ],
        [
          "Realized P&L",
          global.consolidated.inrRealizedPnl,
          global.usSummary.realizedPnl,
          global.consolidated.usdRealizedPnlInrEquivalent,
          global.consolidated.totalRealizedPnlInrEquivalent,
        ],
        [
          "Unrealized P&L",
          global.consolidated.inrUnrealizedPnl,
          global.usSummary.unrealizedPnl,
          global.consolidated.usdUnrealizedPnlInrEquivalent,
          global.consolidated.totalUnrealizedPnlInrEquivalent,
        ],
        [
          "Total Pool Valuation",
          global.indianSummary.totalPortfolioValue,
          global.usSummary.totalPortfolioValue,
          "-",
          global.consolidated.totalPoolValueInrEquivalent,
        ],
      ],
      metaNotes: [
        `FX Rate Used: 1 USD = ${global.consolidated.fx.rate} INR (${global.consolidated.fx.source} @ ${global.consolidated.fx.effectiveAt})`,
        global.consolidated.fx.disclaimer,
      ],
    };
  }

  if (params.reportType === "indian" || params.reportType === "us") {
    const market = params.reportType === "indian" ? "INDIA" : "US";
    const canViewAll = hasPermission(actor, PERMISSIONS.PORTFOLIO_VIEW_ALL);

    let holdings;
    if (canViewAll && !params.userId) {
      const global = await getGlobalDashboard(actor);
      holdings = global.allHoldings.filter((h) => h.market === market);
    } else {
      assertCanViewUserPortfolio(actor, targetUserId);
      const portfolio = await getUserPortfolio(actor, targetUserId);
      holdings = portfolio.holdings.filter((h) => h.market === market);
    }

    return {
      title: `${market === "INDIA" ? "Indian (INR)" : "US (USD)"} Holdings & P&L Report`,
      filenameBase: `${market.toLowerCase()}-portfolio-report`,
      headers: [
        "Owner",
        "Symbol",
        "Stock Name",
        "Exchange",
        "Currency",
        "Quantity",
        "Avg Cost",
        "Current LTP",
        "LTP Source",
        "Stale Quote",
        "Invested Value",
        "Market Value",
        "Unrealized P&L",
        "Unrealized P&L %",
        "Realized P&L",
      ],
      rows: holdings.map((h) => [
        h.ownerName,
        h.symbol,
        h.stockName,
        h.exchange,
        h.currency,
        h.quantity,
        h.averageCostPrice,
        h.currentLtp,
        h.ltpSource,
        h.ltpIsStale ? "YES" : "NO",
        h.investedValue,
        h.currentMarketValue,
        h.unrealizedPnl,
        `${h.unrealizedPnlPercent}%`,
        h.realizedPnl,
      ]),
      metaNotes: [`Market: ${market}`],
    };
  }

  if (params.reportType === "transactions") {
    const txns = await listTransactions(actor, {
      userId: params.userId,
      limit: 500,
    });
    return {
      title: "Stock Transaction Ledger Report",
      filenameBase: "transactions-report",
      headers: [
        "Transaction Ref",
        "Date",
        "Owner",
        "Type",
        "Status",
        "Market",
        "Exchange",
        "Symbol",
        "Quantity",
        "Price/Share",
        "Gross Amount",
        "Charges",
        "Net Amount",
        "Cost Basis Used",
        "Realized P&L",
        "Currency",
        "Notes",
      ],
      rows: txns.map((t) => [
        t.transactionRef,
        t.transactionDate.toISOString(),
        t.user.fullName,
        t.type,
        t.status,
        t.market,
        t.stock.exchange.code,
        t.stock.symbol,
        t.quantity.toString(),
        t.pricePerShare.toString(),
        t.grossAmount.toString(),
        t.charges.toString(),
        t.netAmount.toString(),
        t.costBasisUsed?.toString() ?? "",
        t.realizedPnl?.toString() ?? "",
        t.currency,
        t.notes ?? "",
      ]),
      metaNotes: ["Includes POSTED and REVERSED records for full audit traceability."],
    };
  }

  // Individual P&L report
  assertCanViewUserPortfolio(actor, targetUserId);
  const portfolio = await getUserPortfolio(actor, targetUserId);

  return {
    title: `Individual Portfolio Report — ${portfolio.user.fullName}`,
    filenameBase: `individual-pnl-${portfolio.user.username}`,
    headers: [
      "Market / Section",
      "Currency",
      "Total Deposits",
      "Total Withdrawals",
      "Available Cash",
      "Invested Value",
      "Holdings Market Value",
      "Realized P&L",
      "Unrealized P&L",
      "Total P&L",
    ],
    rows: [
      [
        "Indian Portfolio (NSE/BSE)",
        "INR",
        portfolio.indianSummary.totalDeposits,
        portfolio.indianSummary.totalWithdrawals,
        portfolio.indianSummary.availableCash,
        portfolio.indianSummary.investedValue,
        portfolio.indianSummary.currentHoldingsValue,
        portfolio.indianSummary.realizedPnl,
        portfolio.indianSummary.unrealizedPnl,
        portfolio.indianSummary.totalPnl,
      ],
      [
        "US Portfolio (NYSE/NASDAQ)",
        "USD",
        portfolio.usSummary.totalDeposits,
        portfolio.usSummary.totalWithdrawals,
        portfolio.usSummary.availableCash,
        portfolio.usSummary.investedValue,
        portfolio.usSummary.currentHoldingsValue,
        portfolio.usSummary.realizedPnl,
        portfolio.usSummary.unrealizedPnl,
        portfolio.usSummary.totalPnl,
      ],
      [
        "Consolidated Reporting (INR Eq.)",
        "INR",
        "-",
        "-",
        portfolio.consolidated.totalCashInrEquivalent,
        "-",
        portfolio.consolidated.totalHoldingsInrEquivalent,
        portfolio.consolidated.totalRealizedPnlInrEquivalent,
        portfolio.consolidated.totalUnrealizedPnlInrEquivalent,
        portfolio.consolidated.totalPnlInrEquivalent,
      ],
    ],
    metaNotes: [
      `FX Rate Used: 1 USD = ${portfolio.consolidated.fx.rate} INR (${portfolio.consolidated.fx.source})`,
      portfolio.consolidated.fx.disclaimer,
    ],
  };
}

export async function buildExportBuffer(
  actor: AuthUser,
  params: { reportType: ReportType; format: ExportFormat; userId?: string }
): Promise<{ buffer: Buffer; contentType: string; filename: string }> {
  const report = await generateReportData(actor, params);
  const dateStamp = new Date().toISOString().slice(0, 10);

  if (params.format === "csv") {
    const lines: string[] = [];
    lines.push(escapeCsvField(report.title));
    for (const note of report.metaNotes) {
      lines.push(escapeCsvField(note));
    }
    lines.push("");
    lines.push(report.headers.map(escapeCsvField).join(","));
    for (const row of report.rows) {
      lines.push(row.map(escapeCsvField).join(","));
    }
    return {
      buffer: Buffer.from(lines.join("\r\n"), "utf-8"),
      contentType: "text/csv; charset=utf-8",
      filename: `${report.filenameBase}-${dateStamp}.csv`,
    };
  }

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Meridian Pool Terminal";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet("Report");
  sheet.addRow([sanitizeSpreadsheetCell(report.title)]);
  sheet.getRow(1).font = { bold: true, size: 13 };
  for (const note of report.metaNotes) {
    sheet.addRow([sanitizeSpreadsheetCell(note)]);
  }
  sheet.addRow([]);

  const headerRow = sheet.addRow(report.headers.map(sanitizeSpreadsheetCell));
  headerRow.font = { bold: true };

  for (const row of report.rows) {
    sheet.addRow(row.map(sanitizeSpreadsheetCell));
  }

  sheet.columns.forEach((col) => {
    col.width = 20;
  });

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return {
    buffer: Buffer.from(arrayBuffer),
    contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    filename: `${report.filenameBase}-${dateStamp}.xlsx`,
  };
}
