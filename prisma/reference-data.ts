import { Currency, ExchangeCode, Market, PrismaClient, RoleCode } from "@prisma/client";
import { PERMISSION_DEFINITIONS, ROLE_PERMISSION_MATRIX } from "../src/lib/rbac";

export async function ensureReferenceData(prisma: PrismaClient) {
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

  const exchanges = [
    {
      code: ExchangeCode.NSE,
      name: "National Stock Exchange of India",
      market: Market.INDIA,
      currency: Currency.INR,
      yahooSuffix: ".NS",
    },
    {
      code: ExchangeCode.BSE,
      name: "Bombay Stock Exchange",
      market: Market.INDIA,
      currency: Currency.INR,
      yahooSuffix: ".BO",
    },
    {
      code: ExchangeCode.NYSE,
      name: "New York Stock Exchange",
      market: Market.US,
      currency: Currency.USD,
      yahooSuffix: "",
    },
    {
      code: ExchangeCode.NASDAQ,
      name: "NASDAQ Stock Market",
      market: Market.US,
      currency: Currency.USD,
      yahooSuffix: "",
    },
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

  return { rolesMap, permMap, exchangeMap };
}
