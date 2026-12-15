import crypto from "crypto";
import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { cookies, headers } from "next/headers";
import { NextRequest } from "next/server";
import { prisma } from "./db";
import { AuthUser, computeEffectivePermissions } from "./rbac";
import { ForbiddenError, RateLimitError, UnauthorizedError } from "./errors";
import { recordAuditLog } from "./audit";

export const SESSION_COOKIE_NAME = "meridian_session";
const BCRYPT_ROUNDS = 12;

export function isSecureRequest(req: NextRequest): boolean {
  const forwardedProto = req.headers.get("x-forwarded-proto");
  if (forwardedProto) {
    return forwardedProto.split(",")[0].trim().toLowerCase() === "https";
  }
  return req.nextUrl.protocol === "https:";
}

function getJwtSecret(): Uint8Array {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("AUTH_SECRET must be set to at least 32 characters in production");
    }
    return new TextEncoder().encode("dev-meridian-pool-terminal-secret-key-at-least-32-chars");
  }
  return new TextEncoder().encode(secret);
}

export function getSessionTtlHours(): number {
  const parsed = Number(process.env.SESSION_TTL_HOURS ?? "12");
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 12;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export interface RequestMeta {
  ipAddress: string;
  userAgent: string;
}

export async function getRequestMeta(req?: NextRequest): Promise<RequestMeta> {
  if (req) {
    const forwarded = req.headers.get("x-forwarded-for");
    const ip = forwarded ? forwarded.split(",")[0].trim() : req.headers.get("x-real-ip") ?? "127.0.0.1";
    const ua = req.headers.get("user-agent") ?? "unknown";
    return { ipAddress: ip.slice(0, 64), userAgent: ua.slice(0, 256) };
  }
  try {
    const hdrs = await headers();
    const forwarded = hdrs.get("x-forwarded-for");
    const ip = forwarded ? forwarded.split(",")[0].trim() : hdrs.get("x-real-ip") ?? "127.0.0.1";
    const ua = hdrs.get("user-agent") ?? "unknown";
    return { ipAddress: ip.slice(0, 64), userAgent: ua.slice(0, 256) };
  } catch {
    return { ipAddress: "127.0.0.1", userAgent: "unknown" };
  }
}

export function assertSameOrigin(req: NextRequest): void {
  const method = req.method.toUpperCase();
  if (["GET", "HEAD", "OPTIONS"].includes(method)) return;

  const origin = req.headers.get("origin");
  const host = req.headers.get("host");
  if (!origin || !host) return;

  try {
    const originHost = new URL(origin).host;
    if (originHost !== host) {
      throw new ForbiddenError("Cross-origin state-changing request rejected");
    }
  } catch (err) {
    if (err instanceof ForbiddenError) throw err;
    throw new ForbiddenError("Invalid request origin");
  }
}

export async function checkLoginRateLimit(username: string, ipAddress: string): Promise<void> {
  const maxAttempts = Number(process.env.LOGIN_RATE_LIMIT_MAX_ATTEMPTS ?? "8");
  const windowMins = Number(process.env.LOGIN_RATE_LIMIT_WINDOW_MINUTES ?? "15");
  const since = new Date(Date.now() - windowMins * 60 * 1000);

  const [byUser, byIp] = await Promise.all([
    prisma.loginAttempt.count({
      where: { username: username.toLowerCase(), succeeded: false, createdAt: { gte: since } },
    }),
    prisma.loginAttempt.count({
      where: { ipAddress, succeeded: false, createdAt: { gte: since } },
    }),
  ]);

  if (byUser >= maxAttempts || byIp >= maxAttempts * 2) {
    throw new RateLimitError(
      `Too many failed login attempts. Please wait ${windowMins} minutes before retrying.`
    );
  }
}

export async function loginWithCredentials(
  username: string,
  password: string,
  meta: RequestMeta
): Promise<{ user: AuthUser; cookieValue: string; expiresAt: Date }> {
  const normalizedUsername = username.trim().toLowerCase();
  await checkLoginRateLimit(normalizedUsername, meta.ipAddress);

  const userRecord = await prisma.user.findUnique({
    where: { username: normalizedUsername },
    include: {
      userRoles: { include: { role: true } },
      userPermissions: { include: { permission: true } },
    },
  });

  if (!userRecord || !userRecord.isActive) {
    await prisma.$transaction(async (tx) => {
      await tx.loginAttempt.create({
        data: { username: normalizedUsername, ipAddress: meta.ipAddress, succeeded: false },
      });
      await recordAuditLog(tx, {
        actorUserId: userRecord?.id ?? null,
        affectedUserId: userRecord?.id ?? null,
        eventType: "AUTH_LOGIN_FAILED",
        entityType: "User",
        entityId: userRecord?.id ?? null,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          username: normalizedUsername,
          reason: userRecord ? "Account deactivated" : "Invalid credentials",
        },
      });
    });
    throw new UnauthorizedError(
      userRecord && !userRecord.isActive
        ? "This account is deactivated. Contact a Super Admin."
        : "Invalid username or password"
    );
  }

  const valid = await verifyPassword(password, userRecord.passwordHash);
  if (!valid) {
    await prisma.$transaction(async (tx) => {
      await tx.loginAttempt.create({
        data: { username: normalizedUsername, ipAddress: meta.ipAddress, succeeded: false },
      });
      await recordAuditLog(tx, {
        actorUserId: userRecord.id,
        affectedUserId: userRecord.id,
        eventType: "AUTH_LOGIN_FAILED",
        entityType: "User",
        entityId: userRecord.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { username: normalizedUsername, reason: "Invalid password" },
      });
    });
    throw new UnauthorizedError("Invalid username or password");
  }

  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + getSessionTtlHours() * 60 * 60 * 1000);

  const session = await prisma.$transaction(async (tx) => {
    await tx.loginAttempt.create({
      data: { username: normalizedUsername, ipAddress: meta.ipAddress, succeeded: true },
    });
    const createdSession = await tx.session.create({
      data: {
        userId: userRecord.id,
        tokenHash,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        expiresAt,
      },
    });
    await tx.user.update({
      where: { id: userRecord.id },
      data: { lastLoginAt: new Date() },
    });
    await recordAuditLog(tx, {
      actorUserId: userRecord.id,
      affectedUserId: userRecord.id,
      eventType: "AUTH_LOGIN_SUCCESS",
      entityType: "Session",
      entityId: createdSession.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { username: normalizedUsername },
    });
    return createdSession;
  });

  const jwt = await new SignJWT({ sid: session.id, tok: rawToken })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userRecord.id)
    .setIssuedAt()
    .setExpirationTime(expiresAt)
    .sign(getJwtSecret());

  const roles = userRecord.userRoles.map((ur) => ur.role.code);
  const overrides = userRecord.userPermissions.map((up) => ({
    code: up.permission.code,
    granted: up.granted,
  }));

  const authUser: AuthUser = {
    id: userRecord.id,
    username: userRecord.username,
    email: userRecord.email,
    fullName: userRecord.fullName,
    isActive: userRecord.isActive,
    mustResetPassword: userRecord.mustResetPassword,
    roles,
    permissions: computeEffectivePermissions(roles, overrides),
    sessionId: session.id,
  };

  return { user: authUser, cookieValue: jwt, expiresAt };
}

export async function getSessionUserFromCookieValue(cookieValue?: string): Promise<AuthUser | null> {
  if (!cookieValue) return null;

  try {
    const { payload } = await jwtVerify(cookieValue, getJwtSecret());
    const rawToken = payload.tok;
    const userId = payload.sub;
    if (typeof rawToken !== "string" || typeof userId !== "string") return null;

    const tokenHash = hashToken(rawToken);
    const session = await prisma.session.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: {
            userRoles: { include: { role: true } },
            userPermissions: { include: { permission: true } },
          },
        },
      },
    });

    if (!session || session.revokedAt || session.expiresAt < new Date()) {
      return null;
    }
    if (!session.user || !session.user.isActive || session.user.id !== userId) {
      return null;
    }

    const roles = session.user.userRoles.map((ur) => ur.role.code);
    const overrides = session.user.userPermissions.map((up) => ({
      code: up.permission.code,
      granted: up.granted,
    }));

    return {
      id: session.user.id,
      username: session.user.username,
      email: session.user.email,
      fullName: session.user.fullName,
      isActive: session.user.isActive,
      mustResetPassword: session.user.mustResetPassword,
      roles,
      permissions: computeEffectivePermissions(roles, overrides),
      sessionId: session.id,
    };
  } catch {
    return null;
  }
}

export async function getCurrentUser(req?: NextRequest): Promise<AuthUser | null> {
  if (req) {
    const cookieVal = req.cookies.get(SESSION_COOKIE_NAME)?.value;
    return getSessionUserFromCookieValue(cookieVal);
  }
  try {
    const cookieStore = await cookies();
    const cookieVal = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    return getSessionUserFromCookieValue(cookieVal);
  } catch {
    return null;
  }
}

export async function requireAuth(req?: NextRequest): Promise<AuthUser> {
  if (req) {
    assertSameOrigin(req);
  }
  const user = await getCurrentUser(req);
  if (!user) {
    throw new UnauthorizedError("Authentication required");
  }
  return user;
}

export async function logoutSession(sessionId: string, userId: string, meta: RequestMeta): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.session.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await recordAuditLog(tx, {
      actorUserId: userId,
      affectedUserId: userId,
      eventType: "AUTH_LOGOUT",
      entityType: "Session",
      entityId: sessionId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
  });
}

export async function revokeAllUserSessions(
  db: Parameters<typeof recordAuditLog>[0],
  userId: string
): Promise<void> {
  await db.session.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}
