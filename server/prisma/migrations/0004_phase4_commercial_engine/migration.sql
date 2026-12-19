-- Phase 4: Commercial Engine (Learning Packages, Paystack & Offline Payments, Entitlements, Enrolments) + RLS

CREATE TYPE "PackageAccessMode" AS ENUM ('ROLLING_DAYS', 'FIXED_COHORT');
CREATE TYPE "PaymentMethod" AS ENUM ('PAYSTACK', 'OFFLINE_BANK_TRANSFER', 'OFFLINE_CASH');
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'MAKER_VERIFIED', 'SUCCEEDED', 'FAILED', 'REJECTED', 'REFUNDED', 'CHARGEBACK');
CREATE TYPE "EntitlementStatus" AS ENUM ('ACTIVE', 'EXPIRED', 'REVOKED');
CREATE TYPE "EnrolmentStatus" AS ENUM ('ACTIVE', 'EXPIRED', 'REVOKED');

CREATE TABLE "learning_packages" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" UUID NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "name" VARCHAR(160) NOT NULL,
  "slug" VARCHAR(80) NOT NULL,
  "description" TEXT,
  "price_kobo" INTEGER NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'NGN',
  "access_mode" "PackageAccessMode" NOT NULL DEFAULT 'ROLLING_DAYS',
  "duration_days" INTEGER,
  "cohort_start_at" TIMESTAMPTZ,
  "cohort_end_at" TIMESTAMPTZ,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE ("tenant_id", "slug")
);
CREATE INDEX "learning_packages_tenant_active_idx" ON "learning_packages"("tenant_id", "is_active");

CREATE TABLE "package_courses" (
  "tenant_id" UUID NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "package_id" UUID NOT NULL REFERENCES "learning_packages"("id") ON DELETE CASCADE,
  "course_id" UUID NOT NULL REFERENCES "courses"("id") ON DELETE CASCADE,
  PRIMARY KEY ("package_id", "course_id")
);
CREATE INDEX "package_courses_tenant_course_idx" ON "package_courses"("tenant_id", "course_id");

CREATE TABLE "payments" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" UUID NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "package_id" UUID NOT NULL REFERENCES "learning_packages"("id") ON DELETE RESTRICT,
  "student_user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "submitted_by_user_id" UUID NOT NULL,
  "method" "PaymentMethod" NOT NULL,
  "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
  "amount_kobo" INTEGER NOT NULL,
  "platform_fee_kobo" INTEGER NOT NULL DEFAULT 0,
  "institution_net_kobo" INTEGER NOT NULL DEFAULT 0,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'NGN',
  "reference" VARCHAR(120) NOT NULL UNIQUE,
  "external_reference" VARCHAR(120),
  "paystack_subaccount_code" VARCHAR(64),
  "receipt_storage_key" VARCHAR(500),
  "notes" TEXT,
  "maker_user_id" UUID,
  "maker_verified_at" TIMESTAMPTZ,
  "approved_by_user_id" UUID,
  "approved_at" TIMESTAMPTZ,
  "rejected_reason" TEXT,
  "refunded_at" TIMESTAMPTZ,
  "refund_reason" TEXT,
  "package_snapshot_json" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX "payments_tenant_status_created_idx" ON "payments"("tenant_id", "status", "created_at");
CREATE INDEX "payments_tenant_student_idx" ON "payments"("tenant_id", "student_user_id");

CREATE TABLE "entitlements" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" UUID NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "package_id" UUID NOT NULL REFERENCES "learning_packages"("id") ON DELETE RESTRICT,
  "status" "EntitlementStatus" NOT NULL DEFAULT 'ACTIVE',
  "starts_at" TIMESTAMPTZ NOT NULL,
  "expires_at" TIMESTAMPTZ NOT NULL,
  "last_payment_id" UUID,
  "revoked_at" TIMESTAMPTZ,
  "revoked_reason" VARCHAR(255),
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE ("tenant_id", "user_id", "package_id")
);
CREATE INDEX "entitlements_tenant_status_expires_idx" ON "entitlements"("tenant_id", "status", "expires_at");
CREATE INDEX "entitlements_status_expires_idx" ON "entitlements"("status", "expires_at");

CREATE TABLE "course_enrolments" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" UUID NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "course_id" UUID NOT NULL REFERENCES "courses"("id") ON DELETE CASCADE,
  "entitlement_id" UUID NOT NULL REFERENCES "entitlements"("id") ON DELETE CASCADE,
  "status" "EnrolmentStatus" NOT NULL DEFAULT 'ACTIVE',
  "enrolled_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "expires_at" TIMESTAMPTZ NOT NULL,
  "revoked_at" TIMESTAMPTZ,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE ("tenant_id", "user_id", "course_id", "entitlement_id")
);
CREATE INDEX "course_enrolments_tenant_user_status_idx" ON "course_enrolments"("tenant_id", "user_id", "status");
CREATE INDEX "course_enrolments_entitlement_idx" ON "course_enrolments"("entitlement_id");

CREATE TABLE "webhook_events" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "provider" VARCHAR(32) NOT NULL,
  "event_key" VARCHAR(255) NOT NULL UNIQUE,
  "event_type" VARCHAR(80) NOT NULL,
  "payload_json" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "processed_at" TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX "webhook_events_provider_processed_idx" ON "webhook_events"("provider", "processed_at");

-- Defence-in-Depth Row-Level Security (RLS)
ALTER TABLE "learning_packages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "package_courses" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "entitlements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "course_enrolments" ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation_learning_packages ON "learning_packages"
  USING (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id())
  WITH CHECK (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id());

CREATE POLICY tenant_isolation_package_courses ON "package_courses"
  USING (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id())
  WITH CHECK (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id());

CREATE POLICY tenant_isolation_payments ON "payments"
  USING (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id())
  WITH CHECK (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id());

CREATE POLICY tenant_isolation_entitlements ON "entitlements"
  USING (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id())
  WITH CHECK (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id());

CREATE POLICY tenant_isolation_course_enrolments ON "course_enrolments"
  USING (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id())
  WITH CHECK (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id());
