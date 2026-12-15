import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { assertAnyPermission, AuthUser, hasPermission, PERMISSIONS } from "@/lib/rbac";

const PORTFOLIO_EVENT_PREFIXES = [
  "WALLET_",
  "WITHDRAWAL_",
  "TRANSACTION_",
  "MARKET_DATA_",
  "FX_RATE_",
];

export interface AuditQueryFilters {
  userId?: string;
  eventType?: string;
  entityType?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  limit?: number;
}

export async function queryAuditLogs(actor: AuthUser, filters: AuditQueryFilters = {}) {
  assertAnyPermission(actor, [
    PERMISSIONS.AUDIT_VIEW_ALL,
    PERMISSIONS.AUDIT_VIEW_PORTFOLIO,
    PERMISSIONS.AUDIT_VIEW_OWN,
  ]);

  const canViewAll = hasPermission(actor, PERMISSIONS.AUDIT_VIEW_ALL);
  const canViewPortfolio = hasPermission(actor, PERMISSIONS.AUDIT_VIEW_PORTFOLIO);

  const where: Prisma.AuditLogWhereInput = {};

  if (!canViewAll) {
    if (canViewPortfolio) {
      // Global Editor / Viewer: portfolio & transaction activity only (exclude sensitive auth/admin events)
      where.OR = PORTFOLIO_EVENT_PREFIXES.map((prefix) => ({
        eventType: { startsWith: prefix },
      }));
    } else {
      // Local Editor: own activity only
      where.AND = [
        {
          OR: [{ actorUserId: actor.id }, { affectedUserId: actor.id }],
        },
      ];
    }
  }

  if (filters.userId) {
    if (!canViewAll && !canViewPortfolio && filters.userId !== actor.id) {
      where.actorUserId = actor.id;
    } else {
      const userClause: Prisma.AuditLogWhereInput = {
        OR: [{ actorUserId: filters.userId }, { affectedUserId: filters.userId }],
      };
      where.AND = [...(Array.isArray(where.AND) ? where.AND : []), userClause];
    }
  }

  if (filters.eventType) {
    where.eventType = filters.eventType;
  }

  if (filters.entityType) {
    where.entityType = filters.entityType;
  }

  if (filters.dateFrom || filters.dateTo) {
    where.createdAt = {
      ...(filters.dateFrom ? { gte: new Date(filters.dateFrom) } : {}),
      ...(filters.dateTo ? { lte: new Date(`${filters.dateTo}T23:59:59.999Z`) } : {}),
    };
  }

  if (filters.search) {
    const searchClause: Prisma.AuditLogWhereInput = {
      OR: [
        { eventType: { contains: filters.search, mode: "insensitive" } },
        { entityType: { contains: filters.search, mode: "insensitive" } },
        { entityId: { contains: filters.search, mode: "insensitive" } },
        { actorUser: { username: { contains: filters.search, mode: "insensitive" } } },
        { actorUser: { fullName: { contains: filters.search, mode: "insensitive" } } },
        { affectedUser: { username: { contains: filters.search, mode: "insensitive" } } },
        { affectedUser: { fullName: { contains: filters.search, mode: "insensitive" } } },
      ],
    };
    where.AND = [...(Array.isArray(where.AND) ? where.AND : []), searchClause];
  }

  return prisma.auditLog.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: Math.min(filters.limit ?? 200, 500),
    include: {
      actorUser: { select: { id: true, username: true, fullName: true } },
      affectedUser: { select: { id: true, username: true, fullName: true } },
    },
  });
}
