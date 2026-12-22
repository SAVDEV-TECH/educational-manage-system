# Environments & Production Go-Live Runbook

| Environment | Purpose |
| --- | --- |
| `local` | Developer workstation with optional `docker-compose.yml` Postgres 16 + Redis 7, or zero-DB in-memory demo mode (`USE_IN_MEMORY_STORE=true`). |
| `development` | Shared integration environment for active feature branches. |
| `staging` | Production-like acceptance environment using Paystack `sk_test_` keys and staging Cloudflare R2/Stream. |
| `production` | Live customer environment with rotated secrets, PostgreSQL RLS enforced via non-superuser DB role, backups, TLS, and alerting. |

---

## 1. Pre-Launch Infrastructure Checklist

Before flipping `APP_ENV=production` and `NODE_ENV=production`, provision these external services:

1. **Domain & TLS DNS**
   - `app.yourdomain.com` → Next.js Web App (`apps/web`)
   - `api.yourdomain.com` → Fastify API (`server`)
   - Ensure HTTPS TLS termination at your reverse proxy / load balancer and set `TRUST_PROXY=true`.
   - Set `CORS_ORIGIN=https://app.yourdomain.com` and `APP_BASE_URL=https://app.yourdomain.com`.

2. **Managed PostgreSQL 16 + Redis 7**
   - Provision PostgreSQL 16 (e.g., Neon, Supabase, AWS RDS, or Railway Postgres) with automated daily backups and point-in-time recovery (PITR).
   - Provision Redis 7 (e.g., Upstash Redis or managed Redis) for the BullMQ worker (`apps/worker`).
   - **PostgreSQL RLS Enforcement:** PostgreSQL superusers bypass RLS automatically. Create a dedicated non-superuser application role (e.g., `edu_app`) for runtime `DATABASE_URL` and keep a separate migration role for `prisma migrate deploy`:
     ```sql
     CREATE ROLE edu_app LOGIN PASSWORD 'strong-random-password' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
     GRANT USAGE ON SCHEMA public TO edu_app;
     GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO edu_app;
     ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO edu_app;
     ```
   - Set `ENABLE_POSTGRES_RLS=true` in production.

3. **Cryptographic Secrets Generation**
   The server **refuses to boot in production** if default dev secrets or `USE_IN_MEMORY_STORE=true` are detected (`assertProductionEnv`). Generate fresh secrets:
   ```bash
   # Generate 32-byte (64-hex-char) keys for each secret:
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
   Set distinct random values for:
   - `JWT_ACCESS_SECRET`
   - `JWT_REFRESH_SECRET`
   - `COOKIE_SECRET`
   - `MFA_ENCRYPTION_KEY` (must be exactly 64 hex chars / 32 bytes)
   - `MEDIA_SIGNING_SECRET`

4. **Paystack Live Configuration (NGN / kobo)**
   - Complete Paystack business KYC and retrieve `PAYSTACK_SECRET_KEY` (`sk_live_...`) and `PAYSTACK_WEBHOOK_SECRET`.
   - In the Paystack Dashboard → Settings → API Keys & Webhooks, configure:
     - **Webhook URL:** `https://api.yourdomain.com/api/v1/webhooks/paystack`
   - Onboard each institution's bank settlement account as a Paystack Subaccount (`ACCT_...`) and save its code under `/t/[slug]/admin/settings`.
   - Set `PLATFORM_FEE_BPS` (e.g., `500` = 5.00% platform commission).

5. **Cloudflare R2 & Cloudflare Stream**
   - Create a **private** Cloudflare R2 bucket (never make it public) and generate an R2 API Token (`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`).
   - Add a bucket CORS policy allowing `PUT` and `GET` from `https://app.yourdomain.com`.
   - Enable Cloudflare Stream, require signed URLs on uploaded videos, and set `CLOUDFLARE_STREAM_ACCOUNT_ID` and `CLOUDFLARE_STREAM_API_TOKEN`.
   - When real credentials are set, the API automatically switches from local mock URLs to genuine **AWS SigV4 presigned R2 URLs** and **Cloudflare Stream Direct Creator Upload + Signed Playback Tokens**.

6. **Transactional Email (Resend)**
   - Verify your sending domain (SPF, DKIM, DMARC) in Resend.
   - Set `RESEND_API_KEY=re_...` and `EMAIL_FROM="Your Platform <noreply@yourdomain.com>"`.
   - Invitations (`/invite/[token]`) and password recovery (`/reset-password?token=...`) are dispatched automatically.

7. **Google Sign-In & Google One Tap (Google Identity Services)**
   - In Google Cloud Console → **APIs & Services → Credentials → Create OAuth client ID (Web application)**:
     - Add **Authorized JavaScript origins**: `https://app.yourdomain.com` (or `https://educational-manage-system.vercel.app`) and `http://localhost:3000` for local testing.
   - Copy the Client ID (`*.apps.googleusercontent.com`) and set `GOOGLE_CLIENT_ID` in Vercel Project Settings → Environment Variables (no client secret is required for Google Identity Services ID token verification; the backend cryptographically verifies RS256 signatures against Google's JWKS).

---

## 2. Database Migration & Initial Seed

Run migrations against your production database before starting the API containers:

```bash
DATABASE_URL="<migration-role-url>" pnpm --filter @edu/server db:migrate
```

Seed canonical roles, permissions, and SaaS subscription plans (edit or remove demo users before seeding production, or bootstrap your first `SUPER_ADMIN` directly):

```bash
DATABASE_URL="<migration-role-url>" pnpm --filter @edu/server db:seed
```

---

## 3. Deploying with Docker / Cloud Platforms

Three multi-stage production Dockerfiles are provided at the repository root:
- `Dockerfile.api` — Fastify 5 REST API (`/health/live`, `/health/ready`, `/api/v1/*`)
- `Dockerfile.worker` — BullMQ background worker (15-minute repeatable entitlement expiry sweep)
- `Dockerfile.web` — Next.js 15 frontend

### Option A: Managed Cloud (Recommended)
- **Web (`apps/web`):** Deploy on **Vercel** (root directory `apps/web`, set `NEXT_PUBLIC_API_URL=https://api.yourdomain.com/api/v1`).
- **API (`server`) + Worker (`apps/worker`):** Deploy `Dockerfile.api` and `Dockerfile.worker` on **Railway**, **Render**, **Fly.io**, or **AWS ECS**.
- Configure health checks on the API service to `GET /health/ready` (returns `200` when PostgreSQL responds to `SELECT 1`, `503` otherwise).

### Option B: Self-Hosted Docker Compose
```bash
cp .env.example .env
# Edit .env with real production secrets & credentials
docker compose -f docker-compose.prod.yml up -d --build
```

---

## 4. Post-Launch Verification & Operations
1. Confirm `GET https://api.yourdomain.com/health/ready` returns `{"success":true,"data":{"status":"ready","db":"ok","env":"production"}}`.
2. Register the first academy at `https://app.yourdomain.com/register`, enable TOTP MFA at `/security`, and configure a Paystack subaccount.
3. Run a live ₦100 test checkout through Paystack and verify webhook settlement + entitlement grant + refund revocation.
4. Connect error monitoring (e.g., Sentry), uptime checks on `/health/ready`, and PostgreSQL backup restore drills.
