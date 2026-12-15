import { NextRequest, NextResponse } from "next/server";
import {
  getRequestMeta,
  hashPassword,
  requireAuth,
  verifyPassword,
} from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { handleApiError, UnauthorizedError } from "@/lib/errors";
import { changeOwnPasswordSchema } from "@/lib/validators";

export async function POST(req: NextRequest) {
  try {
    const actor = await requireAuth(req);
    const meta = await getRequestMeta(req);
    const parsed = changeOwnPasswordSchema.parse(await req.json());

    const userRecord = await prisma.user.findUniqueOrThrow({ where: { id: actor.id } });
    const valid = await verifyPassword(parsed.currentPassword, userRecord.passwordHash);
    if (!valid) {
      throw new UnauthorizedError("Current password is incorrect");
    }

    const newHash = await hashPassword(parsed.newPassword);
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: actor.id },
        data: { passwordHash: newHash, mustResetPassword: false },
      });
      await recordAuditLog(tx, {
        actorUserId: actor.id,
        affectedUserId: actor.id,
        eventType: "USER_OWN_PASSWORD_CHANGED",
        entityType: "User",
        entityId: actor.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
