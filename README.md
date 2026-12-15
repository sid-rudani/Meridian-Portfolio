# Meridian Pool Terminal — Internal Investment Pool & Portfolio Management Platform

A secure, multi-user investment pool and portfolio management terminal for tracking manual equity investments across **Indian (NSE/BSE, INR)** and **US (NYSE/NASDAQ, USD)** stock markets.

> **Important Scope Notice**: This is a manual portfolio ledger and analytics terminal. It does **not** connect to brokerages or execute live market orders.

---

## Key Capabilities

- **Independent Currency Wallets**: Every user has two strictly isolated wallets (`INDIA / INR` and `US / USD`). Balances are never auto-converted or merged.
- **Consolidated Reporting (Reporting-Only FX)**: Converts USD values to INR equivalent using a configurable/refreshable `USD/INR` FX rate strictly for consolidated reporting, clearly displaying original INR/USD figures, FX rate, and timestamp.
- **Role-Based Access Control (RBAC)**:
  - `SUPER_ADMIN`: Full user lifecycle, role assignment, withdrawal approval/rejection, balance adjustments, FX & platform settings, all portfolios, all audit logs, and reports.
  - `GLOBAL_EDITOR`: View all portfolios/transactions, record manual buy/sell entries and auditable transaction reversals/corrections across users.
  - `LOCAL_EDITOR`: Manage own INR & USD wallets, deposit funds, submit withdrawal requests, record own buy/sell entries, view own P&L and audit activity.
  - `VIEWER`: Read-only access to global & individual portfolios, holdings, transactions, and reports.
- **Weighted Average Cost & Exact Decimal Accounting**: Uses PostgreSQL `DECIMAL(18,4)` / `DECIMAL(18,6)` and `decimal.js` (zero IEEE-754 floating-point math) with atomic row-level locking (`SELECT ... FOR UPDATE`), `CashLedgerEntry` reconciliation, and idempotency keys.
- **Auditable Transaction Reversals**: Never silently overwrites financial history. Reversals mark original transactions `REVERSED`, post offsetting cash ledger entries, and replay remaining `POSTED` transactions chronologically to recalculate holdings.
- **Isolated Market Data Service**: `MarketDataProvider` interface backed by `YahooFinanceProvider` (`.NS`, `.BO`, US symbols, and `USDINR=X`) with TTL caching, batching, stale-quote retention on upstream errors, and delayed/unofficial quote disclosures.
- **Append-Only Audit Trail**: Enforced at the PostgreSQL trigger level (`AuditLog` and `CashLedgerEntry` reject `UPDATE` and `DELETE`).

---

## Technology Stack

- **Frontend / Backend**: Next.js 15 (App Router) + TypeScript
- **Styling / UI**: Tailwind CSS + shadcn/ui-style Radix primitives + Recharts + Lucide icons
- **Database / ORM**: PostgreSQL + Prisma
- **Auth & Security**: `jose` signed HTTP-only JWT cookies + DB-backed `Session` table, `bcryptjs` password hashing, persistent `LoginAttempt` rate limiting, Same-Origin CSRF validation
- **Testing**: Vitest (unit + real PostgreSQL integration tests)

---

## Environment Variables

Copy `.env.example` to `.env` and configure:

| Variable | Description | Example |
|---|---|---|
| `DATABASE_URL` | Pooled PostgreSQL connection URL (runtime) | `postgresql://postgres:postgres@localhost:5432/moneybhai?schema=public` |
| `DIRECT_URL` | Direct PostgreSQL connection URL (Prisma migrations) | `postgresql://postgres:postgres@localhost:5432/moneybhai?schema=public` |
| `AUTH_SECRET` | Random 32+ character signing key for session JWTs | `openssl rand -hex 32` |
| `SESSION_TTL_HOURS` | Session lifetime in hours | `12` |
| `NEXT_PUBLIC_APP_NAME` | Terminal display title | `Meridian Pool Terminal` |
| `APP_URL` | Canonical application URL | `http://localhost:3000` |
| `MARKET_DATA_PROVIDER` | Market data provider identifier | `yahoo` |
| `MARKET_QUOTE_CACHE_TTL_SECONDS` | Cache TTL before re-fetching Yahoo quotes | `60` |
| `MARKET_DATA_TIMEOUT_MS` | HTTP timeout for market quote requests | `8000` |
| `DEFAULT_USD_INR_RATE` | Fallback USD→INR reporting rate if none in DB | `85.50` |
| `FX_PROVIDER` | FX provider identifier | `yahoo` |
| `LOGIN_RATE_LIMIT_MAX_ATTEMPTS` | Failed login threshold before lockout | `8` |
| `LOGIN_RATE_LIMIT_WINDOW_MINUTES` | Rate-limit lookback window in minutes | `15` |

---

## Local Setup & Seeding

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Configure `.env`**:
   ```bash
   cp .env.example .env
   ```

3. **Run database migrations and generate Prisma Client**:
   ```bash
   npx prisma migrate deploy
   npx prisma generate
   ```

4. **Seed development data** (demo users, roles, exchanges, sample deposits, trades, quotes):
   ```bash
   npm run db:seed
   ```

5. **Start the development server**:
   ```bash
   npm run dev
   ```

### Development Demo Accounts (Development Only)

All seeded development accounts use password `Password@123`:
- `superadmin` — Super Admin
- `globaleditor` — Global Editor
- `local_rohan` — Local Editor (with INR & USD holdings + 1 pending withdrawal)
- `local_ananya` — Local Editor (with INR & USD holdings)
- `viewer` — Viewer (read-only)

> **Security Note**: Do **not** run `prisma/seed.ts` demo accounts in production without changing passwords or provisioning real internal accounts.

---

## Running Tests

Ensure a PostgreSQL test database exists (e.g., `moneybhai_test`), apply migrations, and run Vitest:

```bash
createdb -h localhost -p 5432 -U postgres moneybhai_test
DATABASE_URL="postgresql://postgres@localhost:5432/moneybhai_test?schema=public" \
DIRECT_URL="postgresql://postgres@localhost:5432/moneybhai_test?schema=public" \
npx prisma migrate deploy

DATABASE_URL="postgresql://postgres@localhost:5432/moneybhai_test?schema=public" \
DIRECT_URL="postgresql://postgres@localhost:5432/moneybhai_test?schema=public" \
npm test
```

Additional verification checks:
```bash
npm run typecheck
npm run lint
npm run build
```

---

## Deployment (Vercel + Supabase PostgreSQL)

1. **Create a Supabase PostgreSQL project**:
   - Copy the **Transaction/Session Pooler** connection string (`?pgbouncer=true`) into `DATABASE_URL`.
   - Copy the **Direct** connection string (port `5432`) into `DIRECT_URL`.
2. **Apply production migrations**:
   ```bash
   DATABASE_URL="..." DIRECT_URL="..." npx prisma migrate deploy
   ```
3. **Initialize production Roles, Permissions, Exchanges, and your initial Super Admin** (do not seed demo accounts in production; create a secure Super Admin via a one-off script or SQL/Prisma studio).
4. **Deploy to Vercel**:
   - Connect the repository in Vercel.
   - Set all Environment Variables (`DATABASE_URL`, `DIRECT_URL`, `AUTH_SECRET`, etc.) in Vercel Project Settings.
   - Build Command: `npx prisma generate && npm run build`.
   - Verify `/api/health` returns `{ "status": "ok" }` after deployment.
