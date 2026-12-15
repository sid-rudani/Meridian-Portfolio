import { Currency, Market, RoleCode } from "@prisma/client";
import { prisma } from "@/lib/db";
import { hashPassword, RequestMeta, revokeAllUserSessions } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { AuthUser, assertPermission, isSuperAdmin, PERMISSIONS } from "@/lib/rbac";

export interface CreateUserInput {
  username: string;
  fullName: string;
  email?: string;
  password: string;
  role: RoleCode;
  notes?: string;
}

export async function listUsers(actor: AuthUser) {
  assertPermission(actor, PERMISSIONS.USERS_VIEW_ALL);

  const users = await prisma.user.findMany({
    orderBy: [{ createdAt: "asc" }],
    include: {
      userRoles: { include: { role: true } },
      userPermissions: { include: { permission: true } },
      wallets: {
        orderBy: { currency: "asc" },
      },
    },
  });

  return users.map((u) => ({
    id: u.id,
    username: u.username,
    email: u.email,
    fullName: u.fullName,
    isActive: u.isActive,
    mustResetPassword: u.mustResetPassword,
    notes: u.notes,
    lastLoginAt: u.lastLoginAt,
    createdAt: u.createdAt,
    roles: u.userRoles.map((ur) => ur.role.code),
    permissionOverrides: u.userPermissions.map((up) => ({
      code: up.permission.code,
      granted: up.granted,
    })),
    wallets: u.wallets.map((w) => ({
      id: w.id,
      market: w.market,
      currency: w.currency,
      cashBalance: w.cashBalance.toString(),
      totalDeposited: w.totalDeposited.toString(),
      totalWithdrawn: w.totalWithdrawn.toString(),
    })),
  }));
}

export async function createUserAccount(
  actor: AuthUser,
  input: CreateUserInput,
  meta: RequestMeta
) {
  assertPermission(actor, PERMISSIONS.USERS_CREATE);

  if (input.role === RoleCode.SUPER_ADMIN && !isSuperAdmin(actor)) {
    throw new ForbiddenError("Only a Super Admin can create a Super Admin account");
  }

  const normalizedUsername = input.username.trim().toLowerCase();
  const normalizedEmail = input.email && input.email.trim() !== "" ? input.email.trim().toLowerCase() : null;

  const existing = await prisma.user.findFirst({
    where: {
      OR: [
        { username: normalizedUsername },
        ...(normalizedEmail ? [{ email: normalizedEmail }] : []),
      ],
    },
  });
  if (existing) {
    throw new ConflictError("A user with that username or email already exists");
  }

  const role = await prisma.role.findUnique({ where: { code: input.role } });
  if (!role) {
    throw new ValidationError(`Role ${input.role} is not initialized in the database`);
  }

  const passwordHash = await hashPassword(input.password);

  const created = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        username: normalizedUsername,
        fullName: input.fullName.trim(),
        email: normalizedEmail,
        passwordHash,
        isActive: true,
        mustResetPassword: true,
        notes: input.notes?.trim() || null,
      },
    });

    await tx.userRole.create({
      data: {
        userId: user.id,
        roleId: role.id,
        assignedById: actor.id,
      },
    });

    // Always create two completely independent wallets: INDIA (INR) & US (USD)
    await tx.wallet.createMany({
      data: [
        { userId: user.id, market: Market.INDIA, currency: Currency.INR },
        { userId: user.id, market: Market.US, currency: Currency.USD },
      ],
    });

    await recordAuditLog(tx, {
      actorUserId: actor.id,
      affectedUserId: user.id,
      eventType: "USER_CREATED",
      entityType: "User",
      entityId: user.id,
      newValue: {
        username: user.username,
        fullName: user.fullName,
        email: user.email,
        role: input.role,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return user;
  });

  return created;
}

export interface UpdateUserInput {
  fullName?: string;
  email?: string | null;
  notes?: string | null;
  isActive?: boolean;
  role?: RoleCode;
  newPassword?: string;
  permissionOverrides?: Array<{ permissionCode: string; granted: boolean | null }>;
}

export async function updateUserAccount(
  actor: AuthUser,
  targetUserId: string,
  input: UpdateUserInput,
  meta: RequestMeta
) {
  const target = await prisma.user.findUnique({
    where: { id: targetUserId },
    include: {
      userRoles: { include: { role: true } },
      userPermissions: { include: { permission: true } },
    },
  });

  if (!target) {
    throw new NotFoundError("User not found");
  }

  const targetIsSuperAdmin = target.userRoles.some((ur) => ur.role.code === RoleCode.SUPER_ADMIN);

  if (targetIsSuperAdmin && !isSuperAdmin(actor)) {
    throw new ForbiddenError("Super Admin accounts and permissions cannot be modified by non-Super Admins");
  }

  if (input.fullName !== undefined || input.email !== undefined || input.notes !== undefined) {
    assertPermission(actor, PERMISSIONS.USERS_EDIT);
  }
  if (input.isActive !== undefined) {
    assertPermission(actor, PERMISSIONS.USERS_DEACTIVATE);
  }
  if (input.role !== undefined) {
    assertPermission(actor, PERMISSIONS.ROLES_ASSIGN);
  }
  if (input.newPassword !== undefined) {
    assertPermission(actor, PERMISSIONS.USERS_RESET_PASSWORD);
  }
  if (input.permissionOverrides !== undefined) {
    assertPermission(actor, PERMISSIONS.PERMISSIONS_MANAGE);
  }

  // Prevent removing/deactivating the last active Super Admin
  if (targetIsSuperAdmin && (input.isActive === false || (input.role && input.role !== RoleCode.SUPER_ADMIN))) {
    const activeSuperAdmins = await prisma.user.count({
      where: {
        isActive: true,
        userRoles: { some: { role: { code: RoleCode.SUPER_ADMIN } } },
      },
    });
    if (activeSuperAdmins <= 1) {
      throw new ForbiddenError("Cannot deactivate or demote the last active Super Admin");
    }
  }

  if (input.role === RoleCode.SUPER_ADMIN && !isSuperAdmin(actor)) {
    throw new ForbiddenError("Only a Super Admin can assign the Super Admin role");
  }

  const normalizedEmail =
    input.email === undefined
      ? undefined
      : input.email === null || input.email.trim() === ""
      ? null
      : input.email.trim().toLowerCase();

  const updated = await prisma.$transaction(async (tx) => {
    const previousSnapshot = {
      fullName: target.fullName,
      email: target.email,
      isActive: target.isActive,
      notes: target.notes,
      roles: target.userRoles.map((ur) => ur.role.code),
    };

    const dataToUpdate: Record<string, unknown> = {};
    if (input.fullName !== undefined) dataToUpdate.fullName = input.fullName.trim();
    if (normalizedEmail !== undefined) dataToUpdate.email = normalizedEmail;
    if (input.notes !== undefined) dataToUpdate.notes = input.notes?.trim() || null;
    if (input.isActive !== undefined) dataToUpdate.isActive = input.isActive;
    if (input.newPassword !== undefined) {
      dataToUpdate.passwordHash = await hashPassword(input.newPassword);
      dataToUpdate.mustResetPassword = true;
    }

    const updatedUser =
      Object.keys(dataToUpdate).length > 0
        ? await tx.user.update({ where: { id: targetUserId }, data: dataToUpdate })
        : target;

    if (input.role !== undefined) {
      const newRole = await tx.role.findUnique({ where: { code: input.role } });
      if (!newRole) throw new ValidationError(`Invalid role: ${input.role}`);

      await tx.userRole.deleteMany({ where: { userId: targetUserId } });
      await tx.userRole.create({
        data: {
          userId: targetUserId,
          roleId: newRole.id,
          assignedById: actor.id,
        },
      });

      await recordAuditLog(tx, {
        actorUserId: actor.id,
        affectedUserId: targetUserId,
        eventType: "USER_ROLE_CHANGED",
        entityType: "UserRole",
        entityId: targetUserId,
        previousValue: { roles: previousSnapshot.roles },
        newValue: { roles: [input.role] },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    }

    if (input.permissionOverrides && input.permissionOverrides.length > 0) {
      if (targetIsSuperAdmin) {
        throw new ForbiddenError("Super Admin permissions cannot be restricted or overridden");
      }
      for (const ov of input.permissionOverrides) {
        const perm = await tx.permission.findUnique({ where: { code: ov.permissionCode } });
        if (!perm) throw new ValidationError(`Unknown permission code: ${ov.permissionCode}`);

        if (ov.granted === null) {
          await tx.userPermission.deleteMany({
            where: { userId: targetUserId, permissionId: perm.id },
          });
        } else {
          await tx.userPermission.upsert({
            where: { userId_permissionId: { userId: targetUserId, permissionId: perm.id } },
            create: {
              userId: targetUserId,
              permissionId: perm.id,
              granted: ov.granted,
              assignedById: actor.id,
            },
            update: {
              granted: ov.granted,
              assignedById: actor.id,
              assignedAt: new Date(),
            },
          });
        }
      }

      await recordAuditLog(tx, {
        actorUserId: actor.id,
        affectedUserId: targetUserId,
        eventType: "USER_PERMISSIONS_CHANGED",
        entityType: "UserPermission",
        entityId: targetUserId,
        newValue: input.permissionOverrides,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    }

    if (input.isActive !== undefined && input.isActive !== target.isActive) {
      await recordAuditLog(tx, {
        actorUserId: actor.id,
        affectedUserId: targetUserId,
        eventType: input.isActive ? "USER_REACTIVATED" : "USER_DEACTIVATED",
        entityType: "User",
        entityId: targetUserId,
        previousValue: { isActive: target.isActive },
        newValue: { isActive: input.isActive },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      if (!input.isActive) {
        await revokeAllUserSessions(tx, targetUserId);
      }
    }

    if (input.newPassword !== undefined) {
      await recordAuditLog(tx, {
        actorUserId: actor.id,
        affectedUserId: targetUserId,
        eventType: "USER_PASSWORD_RESET",
        entityType: "User",
        entityId: targetUserId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      await revokeAllUserSessions(tx, targetUserId);
    }

    if (input.fullName !== undefined || normalizedEmail !== undefined || input.notes !== undefined) {
      await recordAuditLog(tx, {
        actorUserId: actor.id,
        affectedUserId: targetUserId,
        eventType: "USER_UPDATED",
        entityType: "User",
        entityId: targetUserId,
        previousValue: {
          fullName: target.fullName,
          email: target.email,
          notes: target.notes,
        },
        newValue: {
          fullName: updatedUser.fullName,
          email: updatedUser.email,
          notes: updatedUser.notes,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    }

    return updatedUser;
  });

  return updated;
}
