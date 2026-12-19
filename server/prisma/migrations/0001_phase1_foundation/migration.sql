-- Phase 1 Foundation Migration + Defence-in-Depth PostgreSQL Row-Level Security (RLS)

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Enums
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'DELETED');
CREATE TYPE "RoleScope" AS ENUM ('PLATFORM', 'TENANT');
CREATE TYPE "TenantStatus" AS ENUM ('ACTIVE', 'SOFT_FROZEN', 'SUSPENDED');
CREATE TYPE "MembershipStatus" AS ENUM ('ACTIVE', 'INVITED', 'SUSPENDED');
CREATE TYPE "SubscriptionStatus" AS ENUM ('TRIAL', 'ACTIVE', 'PAST_DUE', 'FROZEN', 'CANCELLED');
CREATE TYPE "CourseStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED', 'WITHDRAWN');
CREATE TYPE "CourseAssignmentRole" AS ENUM ('TEACHER', 'TEACHING_ASSISTANT');
CREATE TYPE "GuardianRelationship" AS ENUM ('PARENT', 'GUARDIAN');

-- Core Identity & Tenancy Tables
CREATE TABLE "users" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "email" VARCHAR(255) NOT NULL UNIQUE,
  "password_hash" TEXT NOT NULL,
  "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
  "is_minor" BOOLEAN NOT NULL DEFAULT false,
  "date_of_birth" DATE,
  "mfa_enabled" BOOLEAN NOT NULL DEFAULT false,
  "mfa_secret_encrypted" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE "user_profiles" (
  "user_id" UUID PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE,
  "full_name" VARCHAR(120) NOT NULL,
  "phone" VARCHAR(24),
  "avatar_url" TEXT,
  "timezone" VARCHAR(64) NOT NULL DEFAULT 'Africa/Lagos',
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE "sessions" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "refresh_token_hash" TEXT NOT NULL UNIQUE,
  "family_id" UUID NOT NULL,
  "user_agent" TEXT,
  "ip_address" VARCHAR(64),
  "expires_at" TIMESTAMPTZ NOT NULL,
  "revoked_at" TIMESTAMPTZ,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX "sessions_user_id_idx" ON "sessions"("user_id");
CREATE INDEX "sessions_family_id_idx" ON "sessions"("family_id");

CREATE TABLE "roles" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "code" VARCHAR(64) NOT NULL UNIQUE,
  "scope" "RoleScope" NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "description" TEXT
);

CREATE TABLE "permissions" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "code" VARCHAR(120) NOT NULL UNIQUE,
  "description" TEXT
);

CREATE TABLE "role_permissions" (
  "role_id" UUID NOT NULL REFERENCES "roles"("id") ON DELETE CASCADE,
  "permission_id" UUID NOT NULL REFERENCES "permissions"("id") ON DELETE CASCADE,
  PRIMARY KEY ("role_id", "permission_id")
);

CREATE TABLE "platform_role_assignments" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "role_id" UUID NOT NULL REFERENCES "roles"("id") ON DELETE CASCADE,
  "granted_by" UUID,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE ("user_id", "role_id")
);

CREATE TABLE "tenants" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "name" VARCHAR(120) NOT NULL,
  "slug" VARCHAR(50) NOT NULL UNIQUE,
  "status" "TenantStatus" NOT NULL DEFAULT 'ACTIVE',
  "currency" VARCHAR(3) NOT NULL DEFAULT 'NGN',
  "timezone" VARCHAR(64) NOT NULL DEFAULT 'Africa/Lagos',
  "paystack_subaccount_code" VARCHAR(64),
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE "tenant_settings" (
  "tenant_id" UUID PRIMARY KEY REFERENCES "tenants"("id") ON DELETE CASCADE,
  "support_email" VARCHAR(255),
  "require_offline_maker_checker" BOOLEAN NOT NULL DEFAULT false,
  "grace_period_days" INTEGER NOT NULL DEFAULT 7,
  "allow_minor_self_signup" BOOLEAN NOT NULL DEFAULT false,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE "tenant_memberships" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" UUID NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "status" "MembershipStatus" NOT NULL DEFAULT 'ACTIVE',
  "joined_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE ("tenant_id", "user_id")
);
CREATE INDEX "tenant_memberships_user_id_idx" ON "tenant_memberships"("user_id");
CREATE INDEX "tenant_memberships_tenant_id_idx" ON "tenant_memberships"("tenant_id");

CREATE TABLE "user_role_assignments" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" UUID NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "membership_id" UUID NOT NULL REFERENCES "tenant_memberships"("id") ON DELETE CASCADE,
  "role_id" UUID NOT NULL REFERENCES "roles"("id") ON DELETE CASCADE,
  "granted_by" UUID,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE ("membership_id", "role_id")
);
CREATE INDEX "user_role_assignments_tenant_id_idx" ON "user_role_assignments"("tenant_id");

CREATE TABLE "staff_invitations" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" UUID NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "email" VARCHAR(255) NOT NULL,
  "full_name" VARCHAR(120),
  "token_hash" TEXT NOT NULL UNIQUE,
  "role_codes" TEXT[] NOT NULL,
  "invited_by_user_id" UUID NOT NULL,
  "expires_at" TIMESTAMPTZ NOT NULL,
  "accepted_at" TIMESTAMPTZ,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX "staff_invitations_tenant_email_idx" ON "staff_invitations"("tenant_id", "email");

CREATE TABLE "subscription_plans" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "code" VARCHAR(32) NOT NULL UNIQUE,
  "name" VARCHAR(80) NOT NULL,
  "monthly_price_kobo" INTEGER NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'NGN',
  "features_json" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "is_active" BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE "tenant_subscriptions" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" UUID NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "plan_id" UUID NOT NULL REFERENCES "subscription_plans"("id"),
  "status" "SubscriptionStatus" NOT NULL DEFAULT 'TRIAL',
  "current_period_start" TIMESTAMPTZ NOT NULL,
  "current_period_end" TIMESTAMPTZ NOT NULL,
  "grace_ends_at" TIMESTAMPTZ,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX "tenant_subscriptions_tenant_status_idx" ON "tenant_subscriptions"("tenant_id", "status");

CREATE TABLE "courses" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" UUID NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "title" VARCHAR(160) NOT NULL,
  "slug" VARCHAR(80) NOT NULL,
  "description" TEXT,
  "status" "CourseStatus" NOT NULL DEFAULT 'DRAFT',
  "created_by_user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE ("tenant_id", "slug")
);
CREATE INDEX "courses_tenant_status_idx" ON "courses"("tenant_id", "status");

CREATE TABLE "course_assignments" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" UUID NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "course_id" UUID NOT NULL REFERENCES "courses"("id") ON DELETE CASCADE,
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "assignment_role" "CourseAssignmentRole" NOT NULL,
  "assigned_by_user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE ("tenant_id", "course_id", "user_id")
);
CREATE INDEX "course_assignments_tenant_user_idx" ON "course_assignments"("tenant_id", "user_id");

CREATE TABLE "guardian_links" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" UUID NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "guardian_user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "child_user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "relationship" "GuardianRelationship" NOT NULL DEFAULT 'PARENT',
  "status" VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE ("tenant_id", "guardian_user_id", "child_user_id")
);
CREATE INDEX "guardian_links_tenant_guardian_idx" ON "guardian_links"("tenant_id", "guardian_user_id");

CREATE TABLE "consent_records" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" UUID REFERENCES "tenants"("id") ON DELETE SET NULL,
  "subject_user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "guardian_user_id" UUID,
  "consent_type" VARCHAR(64) NOT NULL,
  "granted" BOOLEAN NOT NULL,
  "evidence_ref" VARCHAR(255),
  "ip_address" VARCHAR(64),
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX "consent_records_subject_idx" ON "consent_records"("subject_user_id");
CREATE INDEX "consent_records_tenant_idx" ON "consent_records"("tenant_id");

CREATE TABLE "audit_logs" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" UUID REFERENCES "tenants"("id") ON DELETE SET NULL,
  "actor_user_id" UUID REFERENCES "users"("id") ON DELETE SET NULL,
  "action" VARCHAR(120) NOT NULL,
  "resource_type" VARCHAR(80) NOT NULL,
  "resource_id" VARCHAR(120),
  "metadata" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "ip_address" VARCHAR(64),
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX "audit_logs_tenant_created_idx" ON "audit_logs"("tenant_id", "created_at");
CREATE INDEX "audit_logs_actor_created_idx" ON "audit_logs"("actor_user_id", "created_at");

-- =============================================================================
-- Defence-in-Depth Row-Level Security (RLS)
-- Application sets `SET LOCAL app.current_tenant_id = '<uuid>'` per request/tx,
-- or `SET LOCAL app.bypass_rls = 'on'` only for explicit platform/auth lookups.
-- =============================================================================
CREATE OR REPLACE FUNCTION current_app_tenant_id() RETURNS UUID AS $$
  SELECT NULLIF(current_setting('app.current_tenant_id', true), '')::uuid;
$$ LANGUAGE SQL STABLE;

CREATE OR REPLACE FUNCTION is_rls_bypassed() RETURNS BOOLEAN AS $$
  SELECT COALESCE(current_setting('app.bypass_rls', true), '') = 'on';
$$ LANGUAGE SQL STABLE;

ALTER TABLE "tenant_memberships" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "user_role_assignments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "staff_invitations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "courses" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "course_assignments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "guardian_links" ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation_memberships ON "tenant_memberships"
  USING (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id())
  WITH CHECK (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id());

CREATE POLICY tenant_isolation_role_assignments ON "user_role_assignments"
  USING (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id())
  WITH CHECK (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id());

CREATE POLICY tenant_isolation_invitations ON "staff_invitations"
  USING (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id())
  WITH CHECK (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id());

CREATE POLICY tenant_isolation_courses ON "courses"
  USING (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id())
  WITH CHECK (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id());

CREATE POLICY tenant_isolation_course_assignments ON "course_assignments"
  USING (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id())
  WITH CHECK (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id());

CREATE POLICY tenant_isolation_guardian_links ON "guardian_links"
  USING (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id())
  WITH CHECK (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id());
