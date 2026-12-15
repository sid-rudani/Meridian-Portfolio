import { Currency, FXSource } from "@prisma/client";
import { prisma } from "@/lib/db";
import { d, toFixedStr, ZERO } from "@/lib/decimal";
import { recordAuditLog } from "@/lib/audit";
import { RequestMeta } from "@/lib/auth";
import { ValidationError } from "@/lib/errors";
import { assertPermission, AuthUser, PERMISSIONS } from "@/lib/rbac";
import { getMarketDataProvider } from "./market-data";

export async function setManualUsdInrRate(
  actor: AuthUser,
  rateStr: string,
  notes: string | undefined,
  meta: RequestMeta
) {
  assertPermission(actor, PERMISSIONS.FX_MANAGE, "Only Super Admin can manage FX reporting rates");

  const rateDec = d(rateStr);
  if (rateDec.lte(ZERO)) {
    throw new ValidationError("FX rate must be positive");
  }

  return prisma.$transaction(async (tx) => {
    const prev = await tx.fXRate.findFirst({
      where: { baseCurrency: Currency.USD, quoteCurrency: Currency.INR, isActive: true },
      orderBy: { effectiveAt: "desc" },
    });

    await tx.fXRate.updateMany({
      where: { baseCurrency: Currency.USD, quoteCurrency: Currency.INR, isActive: true },
      data: { isActive: false },
    });

    const created = await tx.fXRate.create({
      data: {
        baseCurrency: Currency.USD,
        quoteCurrency: Currency.INR,
        rate: toFixedStr(rateDec, 6),
        source: FXSource.MANUAL,
        isActive: true,
        effectiveAt: new Date(),
        createdById: actor.id,
        notes: notes?.trim() || "Manual reporting FX rate update",
      },
    });

    await recordAuditLog(tx, {
      actorUserId: actor.id,
      eventType: "FX_RATE_UPDATED",
      entityType: "FXRate",
      entityId: created.id,
      previousValue: prev ? { rate: prev.rate.toString(), source: prev.source } : null,
      newValue: { rate: created.rate.toString(), source: created.source, notes: created.notes },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return created;
  });
}

export async function refreshUsdInrRateFromProvider(actor: AuthUser, meta: RequestMeta) {
  assertPermission(actor, PERMISSIONS.MARKET_REFRESH);

  const provider = getMarketDataProvider();
  const result = await provider.fetchUsdInrRate();
  if (!result) {
    return null;
  }

  return prisma.$transaction(async (tx) => {
    const prev = await tx.fXRate.findFirst({
      where: { baseCurrency: Currency.USD, quoteCurrency: Currency.INR, isActive: true },
      orderBy: { effectiveAt: "desc" },
    });

    await tx.fXRate.updateMany({
      where: { baseCurrency: Currency.USD, quoteCurrency: Currency.INR, isActive: true },
      data: { isActive: false },
    });

    const created = await tx.fXRate.create({
      data: {
        baseCurrency: Currency.USD,
        quoteCurrency: Currency.INR,
        rate: toFixedStr(result.rate, 6),
        source: FXSource.YAHOO_FINANCE,
        isActive: true,
        effectiveAt: result.timestamp,
        createdById: actor.id,
        notes: "Refreshed via Yahoo Finance USDINR=X for consolidated reporting",
      },
    });

    await recordAuditLog(tx, {
      actorUserId: actor.id,
      eventType: "FX_RATE_REFRESHED",
      entityType: "FXRate",
      entityId: created.id,
      previousValue: prev ? { rate: prev.rate.toString(), source: prev.source } : null,
      newValue: { rate: created.rate.toString(), source: created.source },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return created;
  });
}
