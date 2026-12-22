# Multi-Tenant Educational Platform

A production-oriented multi-tenant Learning Management System (LMS) and education SaaS platform built for Nigerian tutorial centres and academies (`NGN` minor-unit `kobo` accounting, Paystack subaccounts/splits, offline payment maker-checker, and PostgreSQL Row-Level Security).

## Architecture

- **Monorepo:** `pnpm` workspaces + `Turborepo`
- **`apps/web`:** Next.js 15 App Router + TypeScript + Tailwind CSS
- **`server/`:** Fastify 5 modular-monolith REST API (`/api/v1/*`) + PostgreSQL + Prisma ORM (with PostgreSQL RLS)
- **`apps/worker`:** BullMQ + Redis background worker (repeatable entitlement expiry sweeps & async jobs)
- **`packages/types`:** Shared Zod validation schemas, RBAC permission matrix, and TypeScript DTOs
- **`packages/api-client`:** Typed HTTP API client (`EduApiClient`)
- **`packages/ui`:** Shared React UI primitives

## Implemented Phases

- **Phase 1 — Foundation:** Global user identity, verified tenant membership resolution (`X-Tenant-Slug` / `X-Tenant-Id`), 10 canonical platform & tenant roles, TOTP MFA, refresh-token rotation with family reuse detection, under-13 guardian consent compliance, per-course teacher isolation, soft-freeze protections, PostgreSQL RLS, and immutable audit logs.
- **Phase 2 — Tenant Admin & Platform Operations:** Tenant branding & operational settings, workspace overview metrics, staff invitation lifecycle & revocation, owner-role governance (last-owner protection), member suspension/reactivation, guardian link management, paginated/filterable audit log explorer, and Platform Super-Admin console (`/platform`).
- **Phase 3 — Course & Curriculum Management:** Course catalog filtering, publishing prerequisites & lifecycle state machine (`DRAFT`, `SCHEDULED`, `PUBLISHED`, `ARCHIVED`, `WITHDRAWN`), modules & lessons CRUD with drag/reorder validation, per-course Teacher/TA RBAC, tenant-scoped Cloudflare R2 & Cloudflare Stream media upload intents, and lesson attachments.
- **Phase 4 — Commercial Engine:** NGN `kobo` learning packages (`ROLLING_DAYS` & `FIXED_COHORT`), Paystack subaccount split checkout, HMAC-SHA512 verified idempotent Paystack webhooks (`charge.success`, `refund.processed`, `charge.dispute.*`), offline bank/cash payments with R2 receipt isolation & configurable two-step maker-checker approval, entitlement renewals (`max(now, old_expires_at)`), instant revocation on refunds/chargebacks, and expiry sweeps.
- **Phase 5 — Student Learning & Guardian Oversight:** Entitlement-gated course & lesson access with free preview support, 15-minute HMAC-signed Cloudflare Stream playback & R2 attachment URLs, monotonic watch-time & lesson completion tracking (preserved for paid learners during tenant `SOFT_FROZEN`), Student Learning Dashboard (`/learn`), Course Player (`/learn/[courseId]`), and strictly linked-child Parent/Guardian Oversight Portal (`/guardian`).
- **Phase 6 — Assessments, Grading, Verifiable Certificates, Analytics & Notifications:** Course-scoped quizzes, exams & assignments (`MCQ`, `TRUE_FALSE`, `SHORT_ANSWER`), automatic grading for objective questions with teacher manual grading workflow and per-course isolation, verifiable completion certificates (`CERT-...`) gated on 100% lesson completion and passed assessments with public verification (`/verify/[code]`) and automatic revocation on refunds or Paystack chargebacks, tenant revenue/engagement/assessment analytics (`/admin/analytics`), and live in-app notifications inbox.
- **Phase 7 — Production Launch Readiness:** Live Paystack transaction initialization & return-URL verification (with local fallback), zero-dependency AWS SigV4 presigned Cloudflare R2 URLs & Cloudflare Stream direct upload/signed playback adapters, Resend transactional email service (invitations & password recovery), self-service `/register`, `/invite/[token]`, `/forgot-password`, `/reset-password`, and `/security` (MFA setup & workspace switcher), production fail-fast env validation (`assertProductionEnv`), security response headers, `/health/live` & `/health/ready` probes, multi-stage Dockerfiles (`Dockerfile.api`, `Dockerfile.web`, `Dockerfile.worker`), `docker-compose.prod.yml`, GitHub Actions CI, and Production Go-Live Runbook.

## Local Development

```bash
# 1. Copy environment variables
cp .env.example .env

# 2. Start PostgreSQL 16 + Redis 7 (optional for in-memory integration tests)
docker compose up -d

# 3. Install dependencies
pnpm install

# 4. Generate Prisma client, apply migrations, and seed demo data
pnpm db:generate
pnpm db:migrate
pnpm db:seed

# 5. Verify typecheck, integration tests, and production build
pnpm exec turbo run typecheck --ui=stream
pnpm test:integration
pnpm exec turbo run build --ui=stream
```

## Deploying to Vercel

This monorepo deploys as a single full-stack Vercel project (`apps/web` serves both the Next.js App Router frontend and the embedded Fastify REST API at `/api/v1/*` and `/api/health`):

- **Root Directory:** `apps/web`
- **Framework Preset:** Next.js (configured via `apps/web/vercel.json`)
- **Database:** Set `DATABASE_URL` (PostgreSQL, e.g. Neon / Supabase / Vercel Postgres) and run `pnpm db:migrate && pnpm db:seed` for persistent production storage. When `DATABASE_URL` is omitted, the API automatically falls back to the seeded in-memory demo mode (`owner@acme.local` / `Password123!`).
- **Production Secrets:** Set `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `COOKIE_SECRET`, `MFA_ENCRYPTION_KEY`, `MEDIA_SIGNING_SECRET`, and (when using Paystack) `PAYSTACK_SECRET_KEY` / `PAYSTACK_WEBHOOK_SECRET`.

## Documentation

- [ADR-001: Architecture & Product Decisions](./docs/architecture/adr-001-phase1-decisions.md)
- [API v1 Conventions & Endpoints](./docs/api/v1-conventions.md)
- [Environments & Operations](./docs/operations/environments.md)
