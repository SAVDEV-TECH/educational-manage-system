# ADR-001: Phase 1 Architecture & Product Decisions

**Status:** Accepted  
**Scope:** Phases 1–6 Web MVP

## 1. Launch Scope & Currency
- **v1 Scope:** Web MVP covering Phases 1–6 (Foundation, Tenant Admin, Course Management, Commercial Engine, Student Learning, Assessments).
- **Deferred to v2+:** Expo mobile apps, encrypted offline video downloads, native live classrooms, and AI features.
- **Currency & Market:** Nigeria-first (`NGN`, stored as integer `kobo` minor units).

## 2. Monorepo & Runtime Topology
- **Tooling:** `pnpm` workspaces + `Turborepo`.
- **Web App (`apps/web`):** Next.js App Router + TypeScript + Tailwind CSS.
- **Core Backend (`server/`):** Dedicated Fastify modular-monolith TypeScript API (`/api/v1/*`) + PostgreSQL + Prisma ORM.
- **Background Worker (`apps/worker`):** BullMQ + Redis for entitlement expiry, reminders, and asynchronous jobs.
- **Media:** Cloudflare R2 (files/receipts) + Cloudflare Stream (signed online video playback).

## 3. Identity, Tenant Resolution & Auth
- **Global Identity:** Users hold one global identity (`users`) and belong to zero or more institutions via `tenant_memberships`.
- **Tenant Resolution:** Tenant context is passed via `X-Tenant-Slug` or `X-Tenant-Id` (or subdomain/path routing in Web) and **always verified server-side** against an `ACTIVE` `tenant_memberships` record. Missing or unauthorized memberships return `403 TENANT_ACCESS_DENIED` without leaking tenant existence.
- **First-Party Auth:** HTTP-only cookies for Web + Bearer/refresh tokens ready for future Mobile, refresh-token family reuse detection, and encrypted RFC 6238 TOTP MFA for privileged roles (`SUPER_ADMIN`, `INSTITUTION_OWNER`, `FINANCE_OFFICER`, `SUPPORT_AGENT`).
- **Child Safety:** Learners under 13 require guardian consent (`GUARDIAN_CONSENT_REQUIRED`) recorded in `consent_records` before registration or oversight linking.

## 4. RBAC & Isolation
- **Platform Roles (Global):** `SUPER_ADMIN`, `SUPPORT_AGENT`, `CONTENT_REVIEWER`.
- **Tenant Roles (Multi-Role per Membership):** `INSTITUTION_OWNER`, `INSTITUTION_ADMIN`, `TEACHER`, `TEACHING_ASSISTANT`, `FINANCE_OFFICER`, `STUDENT`, `PARENT_GUARDIAN`.
- **Course Scoping:** `TEACHER` and `TEACHING_ASSISTANT` access is scoped explicitly to assigned courses via `course_assignments`.
- **Defence in Depth:** Repository methods require `tenantId` on every tenant-owned query, backed by PostgreSQL Row-Level Security (RLS) policies in `0001_phase1_foundation/migration.sql`.

## 5. Commercial & SaaS Policies (Phase 4 Baseline)
- **Paystack:** Platform-owned Paystack account using **Subaccounts / Splits** with idempotent webhooks.
- **Packages:** Support both rolling duration (`N` days from purchase) and fixed cohort dates; renewals extend from `max(now, old_expires_at)`.
- **Offline Payments:** Configurable maker-checker, defaulting to single-step approval by `INSTITUTION_OWNER` or `FINANCE_OFFICER` with reference, R2 receipt upload, and audit log.
- **Refunds & Chargebacks:** Immediate entitlement revocation (`status = revoked`) on verified webhook; issued certificates are flagged `revoked`.
- **Tenant SaaS Expiry:** **Soft freeze** (`SOFT_FROZEN`) blocks authoring and new enrolments while allowing existing paid students to finish active entitlements during a grace period before full suspension (`SUSPENDED`).
