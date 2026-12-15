import { Prisma, PrismaClient } from "@prisma/client";

export type DbClient = PrismaClient | Prisma.TransactionClient;

export interface AuditLogInput {
  actorUserId?: string | null;
  affectedUserId?: string | null;
  eventType: string;
  entityType: string;
  entityId?: string | null;
  previousValue?: unknown;
  newValue?: unknown;
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata?: unknown;
}

function sanitizeJson(val: unknown): Prisma.InputJsonValue | typeof Prisma.JsonNull | undefined {
  if (val === undefined) return undefined;
  if (val === null) return Prisma.JsonNull;
  return JSON.parse(JSON.stringify(val)) as Prisma.InputJsonValue;
}

export async function recordAuditLog(db: DbClient, input: AuditLogInput): Promise<void> {
  await db.auditLog.create({
    data: {
      actorUserId: input.actorUserId ?? null,
      affectedUserId: input.affectedUserId ?? null,
      eventType: input.eventType,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      previousValue: sanitizeJson(input.previousValue),
      newValue: sanitizeJson(input.newValue),
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
      metadata: sanitizeJson(input.metadata),
    },
  });
}
