import { RoleCode } from "@prisma/client";
import { ForbiddenError } from "./errors";

export const PERMISSIONS = {
  // User & RBAC management
  USERS_VIEW_ALL: "users:view_all",
  USERS_CREATE: "users:create",
  USERS_EDIT: "users:edit",
  USERS_DEACTIVATE: "users:deactivate",
  USERS_RESET_PASSWORD: "users:reset_password",
  ROLES_ASSIGN: "roles:assign",
  PERMISSIONS_MANAGE: "permissions:manage",

  // Portfolios & Holdings
  PORTFOLIO_VIEW_ALL: "portfolio:view_all",
  PORTFOLIO_VIEW_OWN: "portfolio:view_own",

  // Wallets, Deposits, Withdrawals, Adjustments
  WALLETS_VIEW_ALL: "wallets:view_all",
  WALLETS_VIEW_OWN: "wallets:view_own",
  WALLETS_DEPOSIT_OWN: "wallets:deposit_own",
  WALLETS_DEPOSIT_ANY: "wallets:deposit_any",
  WITHDRAWALS_REQUEST_OWN: "withdrawals:request_own",
  WITHDRAWALS_VIEW_ALL: "withdrawals:view_all",
  WITHDRAWALS_APPROVE: "withdrawals:approve",
  WALLETS_ADJUST: "wallets:adjust",

  // Stock Transactions & Corrections
  TRANSACTIONS_VIEW_ALL: "transactions:view_all",
  TRANSACTIONS_VIEW_OWN: "transactions:view_own",
  TRANSACTIONS_CREATE_OWN: "transactions:create_own",
  TRANSACTIONS_CREATE_ANY: "transactions:create_any",
  TRANSACTIONS_CORRECT: "transactions:correct",

  // Watchlist & Open Position Collaboration
  WATCHLIST_VIEW: "watchlist:view",
  WATCHLIST_MANAGE: "watchlist:manage",
  POSITIONS_VIEW_OPEN: "positions:view_open",
  POSITIONS_COMMENT: "positions:comment",

  // Market Data, FX, Settings, Reports, Audit Logs
  MARKET_REFRESH: "market:refresh",
  FX_MANAGE: "fx:manage",
  SETTINGS_MANAGE: "settings:manage",
  AUDIT_VIEW_ALL: "audit:view_all",
  AUDIT_VIEW_PORTFOLIO: "audit:view_portfolio",
  AUDIT_VIEW_OWN: "audit:view_own",
  REPORTS_VIEW_ALL: "reports:view_all",
  REPORTS_VIEW_OWN: "reports:view_own",
  REPORTS_EXPORT: "reports:export",
} as const;

export type PermissionCode = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const PERMISSION_DEFINITIONS: Array<{
  code: PermissionCode;
  name: string;
  description: string;
  category: string;
}> = [
  { code: PERMISSIONS.USERS_VIEW_ALL, name: "View All Users", description: "View user directory and status", category: "Users" },
  { code: PERMISSIONS.USERS_CREATE, name: "Create Users", description: "Create new user accounts", category: "Users" },
  { code: PERMISSIONS.USERS_EDIT, name: "Edit Users", description: "Update user profile details", category: "Users" },
  { code: PERMISSIONS.USERS_DEACTIVATE, name: "Deactivate/Reactivate Users", description: "Toggle user active status", category: "Users" },
  { code: PERMISSIONS.USERS_RESET_PASSWORD, name: "Reset User Passwords", description: "Reset passwords for other users", category: "Users" },
  { code: PERMISSIONS.ROLES_ASSIGN, name: "Assign & Revoke Roles", description: "Assign or revoke user roles", category: "RBAC" },
  { code: PERMISSIONS.PERMISSIONS_MANAGE, name: "Manage Permissions", description: "Grant or revoke granular permissions", category: "RBAC" },
  { code: PERMISSIONS.PORTFOLIO_VIEW_ALL, name: "View All Portfolios", description: "View global dashboard and all user portfolios", category: "Portfolios" },
  { code: PERMISSIONS.PORTFOLIO_VIEW_OWN, name: "View Own Portfolio", description: "View own portfolio and holdings", category: "Portfolios" },
  { code: PERMISSIONS.WALLETS_VIEW_ALL, name: "View All Wallets", description: "View wallet balances of all users", category: "Wallets" },
  { code: PERMISSIONS.WALLETS_VIEW_OWN, name: "View Own Wallets", description: "View own INR and USD wallets", category: "Wallets" },
  { code: PERMISSIONS.WALLETS_DEPOSIT_OWN, name: "Deposit to Own Wallets", description: "Credit funds into own wallets", category: "Wallets" },
  { code: PERMISSIONS.WALLETS_DEPOSIT_ANY, name: "Deposit to Any Wallet", description: "Record deposits on behalf of any user", category: "Wallets" },
  { code: PERMISSIONS.WITHDRAWALS_REQUEST_OWN, name: "Request Withdrawals", description: "Submit withdrawal requests for own wallets", category: "Wallets" },
  { code: PERMISSIONS.WITHDRAWALS_VIEW_ALL, name: "View All Withdrawals", description: "View withdrawal requests across all users", category: "Wallets" },
  { code: PERMISSIONS.WITHDRAWALS_APPROVE, name: "Approve/Reject Withdrawals", description: "Approve or reject withdrawal requests", category: "Wallets" },
  { code: PERMISSIONS.WALLETS_ADJUST, name: "Auditable Balance Adjustments", description: "Post balance adjustment entries", category: "Wallets" },
  { code: PERMISSIONS.TRANSACTIONS_VIEW_ALL, name: "View All Transactions", description: "View buy/sell/correction history across all users", category: "Transactions" },
  { code: PERMISSIONS.TRANSACTIONS_VIEW_OWN, name: "View Own Transactions", description: "View own transaction history", category: "Transactions" },
  { code: PERMISSIONS.TRANSACTIONS_CREATE_OWN, name: "Create Own Transactions", description: "Record manual buy/sell entries for own portfolio", category: "Transactions" },
  { code: PERMISSIONS.TRANSACTIONS_CREATE_ANY, name: "Create Any User Transactions", description: "Record manual buy/sell entries for any user", category: "Transactions" },
  { code: PERMISSIONS.TRANSACTIONS_CORRECT, name: "Correct/Reverse Transactions", description: "Post auditable transaction reversals/corrections", category: "Transactions" },
  { code: PERMISSIONS.WATCHLIST_VIEW, name: "View Global Watchlist", description: "View the shared global stock watchlist", category: "Watchlist" },
  { code: PERMISSIONS.WATCHLIST_MANAGE, name: "Manage Global Watchlist", description: "Add and remove stocks on the global watchlist", category: "Watchlist" },
  { code: PERMISSIONS.POSITIONS_VIEW_OPEN, name: "View Open Positions Feed", description: "View open pool positions for collaborative target/SL review", category: "Positions" },
  { code: PERMISSIONS.POSITIONS_COMMENT, name: "Comment on Open Positions", description: "Post comments and SL/Target revision suggestions on open positions", category: "Positions" },
  { code: PERMISSIONS.MARKET_REFRESH, name: "Refresh Market Prices", description: "Trigger market data LTP refresh", category: "Market Data" },
  { code: PERMISSIONS.FX_MANAGE, name: "Manage FX Rates", description: "Set or refresh USD/INR reporting FX rate", category: "Platform" },
  { code: PERMISSIONS.SETTINGS_MANAGE, name: "Manage Platform Settings", description: "Modify platform-level settings", category: "Platform" },
  { code: PERMISSIONS.AUDIT_VIEW_ALL, name: "View All Audit Logs", description: "View all system, auth, and financial audit logs", category: "Audit" },
  { code: PERMISSIONS.AUDIT_VIEW_PORTFOLIO, name: "View Portfolio Audit Logs", description: "View portfolio and transaction audit activity", category: "Audit" },
  { code: PERMISSIONS.AUDIT_VIEW_OWN, name: "View Own Audit Logs", description: "View own activity audit logs", category: "Audit" },
  { code: PERMISSIONS.REPORTS_VIEW_ALL, name: "View Global Reports", description: "View global and individual P&L reports", category: "Reports" },
  { code: PERMISSIONS.REPORTS_VIEW_OWN, name: "View Own Reports", description: "View own P&L and transaction reports", category: "Reports" },
  { code: PERMISSIONS.REPORTS_EXPORT, name: "Export Reports", description: "Export CSV and Excel reports", category: "Reports" },
];

export const ROLE_PERMISSION_MATRIX: Record<RoleCode, PermissionCode[]> = {
  SUPER_ADMIN: Object.values(PERMISSIONS),
  GLOBAL_EDITOR: [
    PERMISSIONS.USERS_VIEW_ALL,
    PERMISSIONS.PORTFOLIO_VIEW_ALL,
    PERMISSIONS.PORTFOLIO_VIEW_OWN,
    PERMISSIONS.WALLETS_VIEW_ALL,
    PERMISSIONS.WALLETS_VIEW_OWN,
    PERMISSIONS.WALLETS_DEPOSIT_OWN,
    PERMISSIONS.WITHDRAWALS_REQUEST_OWN,
    PERMISSIONS.WITHDRAWALS_VIEW_ALL,
    PERMISSIONS.TRANSACTIONS_VIEW_ALL,
    PERMISSIONS.TRANSACTIONS_VIEW_OWN,
    PERMISSIONS.TRANSACTIONS_CREATE_OWN,
    PERMISSIONS.TRANSACTIONS_CREATE_ANY,
    PERMISSIONS.TRANSACTIONS_CORRECT,
    PERMISSIONS.WATCHLIST_VIEW,
    PERMISSIONS.WATCHLIST_MANAGE,
    PERMISSIONS.POSITIONS_VIEW_OPEN,
    PERMISSIONS.POSITIONS_COMMENT,
    PERMISSIONS.MARKET_REFRESH,
    PERMISSIONS.AUDIT_VIEW_PORTFOLIO,
    PERMISSIONS.AUDIT_VIEW_OWN,
    PERMISSIONS.REPORTS_VIEW_ALL,
    PERMISSIONS.REPORTS_VIEW_OWN,
    PERMISSIONS.REPORTS_EXPORT,
  ],
  LOCAL_EDITOR: [
    PERMISSIONS.PORTFOLIO_VIEW_OWN,
    PERMISSIONS.WALLETS_VIEW_OWN,
    PERMISSIONS.WALLETS_DEPOSIT_OWN,
    PERMISSIONS.WITHDRAWALS_REQUEST_OWN,
    PERMISSIONS.TRANSACTIONS_VIEW_OWN,
    PERMISSIONS.TRANSACTIONS_CREATE_OWN,
    PERMISSIONS.WATCHLIST_VIEW,
    PERMISSIONS.WATCHLIST_MANAGE,
    PERMISSIONS.POSITIONS_VIEW_OPEN,
    PERMISSIONS.POSITIONS_COMMENT,
    PERMISSIONS.MARKET_REFRESH,
    PERMISSIONS.AUDIT_VIEW_OWN,
    PERMISSIONS.REPORTS_VIEW_OWN,
    PERMISSIONS.REPORTS_EXPORT,
  ],
  VIEWER: [
    PERMISSIONS.USERS_VIEW_ALL,
    PERMISSIONS.PORTFOLIO_VIEW_ALL,
    PERMISSIONS.PORTFOLIO_VIEW_OWN,
    PERMISSIONS.WALLETS_VIEW_ALL,
    PERMISSIONS.WALLETS_VIEW_OWN,
    PERMISSIONS.WITHDRAWALS_VIEW_ALL,
    PERMISSIONS.TRANSACTIONS_VIEW_ALL,
    PERMISSIONS.TRANSACTIONS_VIEW_OWN,
    PERMISSIONS.WATCHLIST_VIEW,
    PERMISSIONS.POSITIONS_VIEW_OPEN,
    PERMISSIONS.AUDIT_VIEW_PORTFOLIO,
    PERMISSIONS.REPORTS_VIEW_ALL,
    PERMISSIONS.REPORTS_VIEW_OWN,
    PERMISSIONS.REPORTS_EXPORT,
  ],
};

export interface AuthUser {
  id: string;
  username: string;
  email: string | null;
  fullName: string;
  isActive: boolean;
  mustResetPassword: boolean;
  roles: RoleCode[];
  permissions: Set<PermissionCode>;
  sessionId: string;
}

export function isSuperAdmin(user: Pick<AuthUser, "roles">): boolean {
  return user.roles.includes(RoleCode.SUPER_ADMIN);
}

export function hasPermission(user: AuthUser, permission: PermissionCode): boolean {
  if (isSuperAdmin(user)) return true;
  return user.permissions.has(permission);
}

export function hasAnyPermission(user: AuthUser, permissions: PermissionCode[]): boolean {
  return permissions.some((p) => hasPermission(user, p));
}

export function assertPermission(user: AuthUser, permission: PermissionCode, message?: string): void {
  if (!hasPermission(user, permission)) {
    throw new ForbiddenError(message ?? `Missing required permission: ${permission}`);
  }
}

export function assertAnyPermission(user: AuthUser, permissions: PermissionCode[], message?: string): void {
  if (!hasAnyPermission(user, permissions)) {
    throw new ForbiddenError(message ?? "Insufficient permissions for this operation");
  }
}

export function canViewUserPortfolio(actor: AuthUser, targetUserId: string): boolean {
  if (actor.id === targetUserId && hasPermission(actor, PERMISSIONS.PORTFOLIO_VIEW_OWN)) {
    return true;
  }
  return hasPermission(actor, PERMISSIONS.PORTFOLIO_VIEW_ALL);
}

export function assertCanViewUserPortfolio(actor: AuthUser, targetUserId: string): void {
  if (!canViewUserPortfolio(actor, targetUserId)) {
    throw new ForbiddenError("You are not authorized to view this user's portfolio");
  }
}

export function canTradeForUser(actor: AuthUser, targetUserId: string): boolean {
  if (hasPermission(actor, PERMISSIONS.TRANSACTIONS_CREATE_ANY)) {
    return true;
  }
  return actor.id === targetUserId && hasPermission(actor, PERMISSIONS.TRANSACTIONS_CREATE_OWN);
}

export function assertCanTradeForUser(actor: AuthUser, targetUserId: string): void {
  if (!canTradeForUser(actor, targetUserId)) {
    throw new ForbiddenError("You are not authorized to record transactions for this portfolio");
  }
}

export function canDepositForUser(actor: AuthUser, targetUserId: string): boolean {
  if (hasPermission(actor, PERMISSIONS.WALLETS_DEPOSIT_ANY)) {
    return true;
  }
  return actor.id === targetUserId && hasPermission(actor, PERMISSIONS.WALLETS_DEPOSIT_OWN);
}

export function assertCanDepositForUser(actor: AuthUser, targetUserId: string): void {
  if (!canDepositForUser(actor, targetUserId)) {
    throw new ForbiddenError("You are not authorized to deposit into this wallet");
  }
}

export function canRequestWithdrawalForUser(actor: AuthUser, targetUserId: string): boolean {
  return actor.id === targetUserId && hasPermission(actor, PERMISSIONS.WITHDRAWALS_REQUEST_OWN);
}

export function assertCanRequestWithdrawalForUser(actor: AuthUser, targetUserId: string): void {
  if (!canRequestWithdrawalForUser(actor, targetUserId)) {
    throw new ForbiddenError("You can only submit withdrawal requests for your own wallets");
  }
}

export function computeEffectivePermissions(
  roles: RoleCode[],
  overrides: Array<{ code: string; granted: boolean }> = []
): Set<PermissionCode> {
  const effective = new Set<PermissionCode>();

  if (roles.includes(RoleCode.SUPER_ADMIN)) {
    for (const perm of Object.values(PERMISSIONS)) {
      effective.add(perm);
    }
    return effective;
  }

  for (const role of roles) {
    const rolePerms = ROLE_PERMISSION_MATRIX[role] ?? [];
    for (const p of rolePerms) {
      effective.add(p);
    }
  }

  for (const ov of overrides) {
    const code = ov.code as PermissionCode;
    if (ov.granted) {
      effective.add(code);
    } else {
      effective.delete(code);
    }
  }

  return effective;
}
