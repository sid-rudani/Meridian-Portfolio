import { Currency, FXSource, Market, PrismaClient, RoleCode } from "@prisma/client";
import bcrypt from "bcryptjs";
import { ensureReferenceData } from "./reference-data";
import { MultiMarketDataProvider } from "../src/services/market-data/multi-provider";

const prisma = new PrismaClient();

async function main() {
  const username = (process.env.ADMIN_USERNAME ?? "superadmin").trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  const fullName = (process.env.ADMIN_FULLNAME ?? "Platform Super Admin").trim();
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase() || null;

  console.log("Bootstrapping production database (roles, permissions, exchanges, superadmin only)...");

  const { rolesMap } = await ensureReferenceData(prisma);

  const existingSuperAdmin = await prisma.user.findFirst({
    where: { userRoles: { some: { role: { code: RoleCode.SUPER_ADMIN } } } },
  });

  let adminId: string;

  if (existingSuperAdmin) {
    console.log(`Super Admin already exists (@${existingSuperAdmin.username}). Skipping user creation.`);
    adminId = existingSuperAdmin.id;
  } else {
    if (!password || password.length < 8) {
      throw new Error(
        "ADMIN_PASSWORD environment variable (at least 8 characters) is required when creating the initial Super Admin."
      );
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          username,
          fullName,
          email,
          passwordHash,
          isActive: true,
          mustResetPassword: false,
          notes: "Initial Production Super Admin",
        },
      });

      await tx.userRole.create({
        data: {
          userId: user.id,
          roleId: rolesMap.get(RoleCode.SUPER_ADMIN)!,
        },
      });

      await tx.wallet.createMany({
        data: [
          { userId: user.id, market: Market.INDIA, currency: Currency.INR },
          { userId: user.id, market: Market.US, currency: Currency.USD },
        ],
      });

      await tx.auditLog.create({
        data: {
          actorUserId: user.id,
          affectedUserId: user.id,
          eventType: "SYSTEM_PRODUCTION_BOOTSTRAP",
          entityType: "User",
          entityId: user.id,
          newValue: { username: user.username, role: RoleCode.SUPER_ADMIN },
        },
      });

      return user;
    });

    adminId = created.id;
    console.log(`Created initial Super Admin: @${created.username} (with independent INR & USD wallets).`);
  }

  // Ensure an active USD/INR reporting rate exists (live Yahoo Finance if reachable, else env default)
  const existingFx = await prisma.fXRate.findFirst({
    where: { baseCurrency: Currency.USD, quoteCurrency: Currency.INR, isActive: true },
  });
  if (!existingFx) {
    const provider = new MultiMarketDataProvider();
    const liveFx = await provider.fetchUsdInrRate().catch(() => null);
    await prisma.fXRate.create({
      data: {
        baseCurrency: Currency.USD,
        quoteCurrency: Currency.INR,
        rate: liveFx ? liveFx.rate : process.env.DEFAULT_USD_INR_RATE ?? "85.50",
        source: liveFx?.source === "YAHOO_FINANCE" ? FXSource.YAHOO_FINANCE : FXSource.MANUAL,
        isActive: true,
        effectiveAt: liveFx ? liveFx.timestamp : new Date(),
        createdById: adminId,
        notes: liveFx
          ? `Initial USD/INR reporting rate synced from ${liveFx.source}`
          : "Initial default USD/INR reporting rate",
      },
    });
  }

  // Ensure default platform settings exist
  await prisma.platformSetting.upsert({
    where: { key: "CONSOLIDATED_REPORTING_CURRENCY" },
    create: {
      key: "CONSOLIDATED_REPORTING_CURRENCY",
      value: "INR",
      description: "Base reporting currency for consolidated multi-market valuation",
      updatedById: adminId,
    },
    update: {},
  });

  await prisma.platformSetting.upsert({
    where: { key: "MARKET_QUOTE_DISCLAIMER" },
    create: {
      key: "MARKET_QUOTE_DISCLAIMER",
      value:
        "Market quotes are sourced via Yahoo Finance (unofficial/delayed) and are for valuation tracking only.",
      description: "Disclosure shown alongside LTP figures",
      updatedById: adminId,
    },
    update: {},
  });

  console.log("Production bootstrap completed cleanly with zero dummy data.");
}

main()
  .catch((e) => {
    console.error("Bootstrap failed:", e instanceof Error ? e.message : e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
