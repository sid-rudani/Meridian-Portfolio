import { NextRequest, NextResponse } from "next/server";
import { getRequestMeta, requireAuth } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { handleApiError } from "@/lib/errors";
import { assertPermission, PERMISSIONS } from "@/lib/rbac";
import { platformSettingSchema } from "@/lib/validators";

export async function GET(req: NextRequest) {
  try {
    const actor = await requireAuth(req);
    assertPermission(actor, PERMISSIONS.SETTINGS_MANAGE);
    const settings = await prisma.platformSetting.findMany({ orderBy: { key: "asc" } });
    return NextResponse.json({ settings });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireAuth(req);
    assertPermission(actor, PERMISSIONS.SETTINGS_MANAGE);
    const meta = await getRequestMeta(req);
    const parsed = platformSettingSchema.parse(await req.json());

    const setting = await prisma.$transaction(async (tx) => {
      const prev = await tx.platformSetting.findUnique({ where: { key: parsed.key } });
      const updated = await tx.platformSetting.upsert({
        where: { key: parsed.key },
        create: {
          key: parsed.key,
          value: parsed.value,
          description: parsed.description ?? null,
          updatedById: actor.id,
        },
        update: {
          value: parsed.value,
          description: parsed.description ?? prev?.description ?? null,
          updatedById: actor.id,
        },
      });
      await recordAuditLog(tx, {
        actorUserId: actor.id,
        eventType: "PLATFORM_SETTING_UPDATED",
        entityType: "PlatformSetting",
        entityId: parsed.key,
        previousValue: prev ? { value: prev.value } : null,
        newValue: { value: parsed.value },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      return updated;
    });

    return NextResponse.json({ setting });
  } catch (err) {
    return handleApiError(err);
  }
}
