# API Documentation — Meridian Pool Terminal

All API routes run under `/api/*`, validate inputs via Zod, enforce Same-Origin checks on state-changing requests, authenticate via HTTP-only session cookies validated against PostgreSQL `Session` records, and enforce centralized RBAC in `src/lib/rbac.ts`.

---

## Authentication

- `POST /api/auth/login`
  - Body: `{ "username": string, "password": string }`
  - Rate-limited via `LoginAttempt`. Logs `AUTH_LOGIN_SUCCESS` / `AUTH_LOGIN_FAILED`. Sets `HttpOnly` cookie `meridian_session`.
- `POST /api/auth/logout`
  - Revokes active DB `Session`, clears cookie, logs `AUTH_LOGOUT`.
- `GET /api/auth/me`
  - Returns authenticated user profile, roles, and effective permission codes.
- `POST /api/auth/change-password`
  - Body: `{ "currentPassword": string, "newPassword": string }`
  - Updates password hash and clears `mustResetPassword`.

## Users & RBAC

- `GET /api/users` *(Requires `users:view_all`)*
  - Lists users, roles, permission overrides, and independent INR/USD wallet summaries.
- `POST /api/users` *(Requires `users:create`; only `SUPER_ADMIN` can create `SUPER_ADMIN`)*
  - Body: `{ username, fullName, email?, password, role, notes? }`
  - Provisions user + `INDIA (INR)` and `US (USD)` wallets atomically.
- `GET /api/users/:id` *(Requires `portfolio:view_all` or own user)*
  - Returns full individual portfolio for user `:id`.
- `PATCH /api/users/:id` *(Granular checks: `users:edit`, `users:deactivate`, `roles:assign`, `users:reset_password`, `permissions:manage`)*
  - Non-Super-Admins cannot modify Super Admin accounts. Last active Super Admin cannot be deactivated or demoted. Deactivation or password reset revokes all active sessions.

## Dashboards & Portfolios

- `GET /api/dashboard/global` *(Requires `portfolio:view_all`)*
  - Returns separate Indian (INR) & US (USD) pool metrics, Consolidated INR reporting totals with FX metadata, user-wise summary table, top holdings, and recent transactions.
- `GET /api/portfolios/:userId` *(Requires `portfolio:view_all` or `userId === actor.id`)*
  - Returns user's Indian portfolio, US portfolio, Consolidated reporting view, and holdings valuation table.

## Wallets, Deposits, Withdrawals & Adjustments

- `GET /api/wallets/:userId` *(Requires `wallets:view_all` or `userId === actor.id`)*
  - Returns user's INR & USD wallets, deposits, withdrawal requests, and `CashLedgerEntry` history.
- `POST /api/deposits` *(Requires `wallets:deposit_own` or `wallets:deposit_any`)*
  - Body: `{ userId?, currency: "INR" | "USD", amount, depositDate, referenceNumber?, notes?, idempotencyKey? }`
  - Credits wallet immediately, inserts `CashLedgerEntry` and `AuditLog`.
- `GET /api/withdrawals` *(Optional `?status=PENDING|APPROVED|REJECTED`)*
  - Returns all requests if `withdrawals:view_all`, else own requests only.
- `POST /api/withdrawals` *(Requires `withdrawals:request_own`)*
  - Body: `{ currency: "INR" | "USD", amount, reason, idempotencyKey? }`
  - Validates available cash minus pending withdrawal requests; creates `PENDING` request.
- `POST /api/withdrawals/:id/review` *(Requires `withdrawals:approve` — `SUPER_ADMIN` only)*
  - Body: `{ decision: "APPROVED" | "REJECTED", reviewNotes? }`
  - Uses `SELECT ... FOR UPDATE` on both `WithdrawalRequest` and `Wallet` to guarantee atomic single deduction.
- `POST /api/adjustments` *(Requires `wallets:adjust` — `SUPER_ADMIN` only)*
  - Body: `{ userId, currency, amount (signed), reason, idempotencyKey? }`
  - Posts auditable balance adjustment and cash ledger entry.

## Stock Transactions & Corrections

- `GET /api/transactions` *(Filters: `userId`, `market`, `type`, `status`, `search`)*
  - Scoped to own user unless `transactions:view_all`.
- `POST /api/transactions` *(Requires `transactions:create_any` or own `transactions:create_own`)*
  - Body: `{ userId, type: "BUY" | "SELL", market: "INDIA" | "US", exchangeCode: "NSE" | "BSE" | "NYSE" | "NASDAQ", symbol, stockName?, quantity, pricePerShare, charges, transactionDate, notes?, idempotencyKey? }`
  - Validates market/exchange/currency consistency, locks wallet & holding, updates weighted average cost basis, and records `CashLedgerEntry` + `AuditLog`.
- `POST /api/transactions/:id/correct` *(Requires `transactions:correct`)*
  - Body: `{ reason, replacement? }`
  - Marks original transaction `REVERSED`, creates `TransactionCorrection`, reverses cash impact, optionally posts replacement trade, and replays remaining `POSTED` transactions chronologically to recompute holdings.

## Market Data, FX, Settings, Audit & Reports

- `POST /api/market-data/refresh` *(Requires `market:refresh`)*
  - Body: `{ force?: boolean, includeFx?: boolean }`
  - Calls isolated `MarketDataProvider` (`YahooFinanceProvider`), caches quotes, and retains prior quotes as `isStale: true` on upstream errors.
- `GET /api/fx` & `POST /api/fx` *(POST requires `fx:manage` — `SUPER_ADMIN`)*
  - Reads or manually sets active `USD -> INR` reporting rate.
- `GET /api/settings` & `POST /api/settings` *(Requires `settings:manage` — `SUPER_ADMIN`)*
- `GET /api/audit-logs` *(Filters: `userId`, `eventType`, `entityType`, `dateFrom`, `dateTo`, `search`, `limit`)*
  - Visibility strictly scoped by role (`SUPER_ADMIN`: all; `GLOBAL_EDITOR`/`VIEWER`: portfolio/transaction events; `LOCAL_EDITOR`: own activity).
- `GET /api/reports/export` *(Requires `reports:export`)*
  - Query params: `type=individual|global|indian|us|consolidated|transactions`, `format=csv|xlsx`, `userId?`.
- `GET /api/health`
  - Verifies PostgreSQL connectivity.
