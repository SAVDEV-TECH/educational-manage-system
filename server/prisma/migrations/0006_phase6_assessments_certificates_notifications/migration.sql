-- Phase 6: Assessments, Grading, Verifiable Certificates & Notifications + PostgreSQL RLS

CREATE TYPE "AssessmentKind" AS ENUM ('QUIZ', 'EXAM', 'ASSIGNMENT');
CREATE TYPE "QuestionType" AS ENUM ('MCQ', 'TRUE_FALSE', 'SHORT_ANSWER');
CREATE TYPE "AttemptStatus" AS ENUM ('IN_PROGRESS', 'SUBMITTED_PENDING_GRADE', 'GRADED');
CREATE TYPE "CertificateStatus" AS ENUM ('ISSUED', 'REVOKED');
CREATE TYPE "NotificationType" AS ENUM (
  'PAYMENT_APPROVED',
  'PAYMENT_REJECTED',
  'PAYMENT_REFUNDED',
  'ASSESSMENT_GRADED',
  'ASSESSMENT_PENDING_GRADE',
  'CERTIFICATE_ISSUED',
  'CERTIFICATE_REVOKED',
  'SYSTEM'
);

CREATE TABLE "assessments" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" UUID NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "course_id" UUID NOT NULL REFERENCES "courses"("id") ON DELETE CASCADE,
  "lesson_id" UUID,
  "title" VARCHAR(160) NOT NULL,
  "description" TEXT,
  "kind" "AssessmentKind" NOT NULL DEFAULT 'QUIZ',
  "pass_score_percent" INTEGER NOT NULL DEFAULT 70,
  "time_limit_minutes" INTEGER,
  "max_attempts" INTEGER NOT NULL DEFAULT 3,
  "is_published" BOOLEAN NOT NULL DEFAULT false,
  "created_by_user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX "assessments_tenant_course_idx" ON "assessments"("tenant_id", "course_id");

CREATE TABLE "assessment_questions" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" UUID NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "assessment_id" UUID NOT NULL REFERENCES "assessments"("id") ON DELETE CASCADE,
  "question_type" "QuestionType" NOT NULL,
  "prompt" TEXT NOT NULL,
  "options" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "correct_answer" TEXT,
  "points" INTEGER NOT NULL DEFAULT 10,
  "position" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX "assessment_questions_tenant_assessment_pos_idx" ON "assessment_questions"("tenant_id", "assessment_id", "position");

CREATE TABLE "assessment_attempts" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" UUID NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "assessment_id" UUID NOT NULL REFERENCES "assessments"("id") ON DELETE CASCADE,
  "course_id" UUID NOT NULL,
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "attempt_number" INTEGER NOT NULL,
  "status" "AttemptStatus" NOT NULL DEFAULT 'IN_PROGRESS',
  "answers_json" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "question_scores_json" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "earned_points" INTEGER NOT NULL DEFAULT 0,
  "total_points" INTEGER NOT NULL DEFAULT 0,
  "score_percent" INTEGER NOT NULL DEFAULT 0,
  "passed" BOOLEAN NOT NULL DEFAULT false,
  "feedback" TEXT,
  "graded_by_user_id" UUID,
  "started_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "expires_at" TIMESTAMPTZ,
  "submitted_at" TIMESTAMPTZ,
  "graded_at" TIMESTAMPTZ,
  UNIQUE ("tenant_id", "assessment_id", "user_id", "attempt_number")
);
CREATE INDEX "assessment_attempts_tenant_assessment_status_idx" ON "assessment_attempts"("tenant_id", "assessment_id", "status");
CREATE INDEX "assessment_attempts_tenant_user_idx" ON "assessment_attempts"("tenant_id", "user_id");

CREATE TABLE "certificates" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" UUID NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "course_id" UUID NOT NULL REFERENCES "courses"("id") ON DELETE CASCADE,
  "entitlement_id" UUID,
  "certificate_code" VARCHAR(64) NOT NULL UNIQUE,
  "status" "CertificateStatus" NOT NULL DEFAULT 'ISSUED',
  "issued_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "revoked_at" TIMESTAMPTZ,
  "revoked_reason" VARCHAR(255),
  UNIQUE ("tenant_id", "user_id", "course_id")
);
CREATE INDEX "certificates_tenant_status_idx" ON "certificates"("tenant_id", "status");
CREATE INDEX "certificates_entitlement_idx" ON "certificates"("entitlement_id");

CREATE TABLE "notifications" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" UUID NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "type" "NotificationType" NOT NULL DEFAULT 'SYSTEM',
  "title" VARCHAR(160) NOT NULL,
  "body" TEXT NOT NULL,
  "metadata" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "read_at" TIMESTAMPTZ,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX "notifications_tenant_user_created_idx" ON "notifications"("tenant_id", "user_id", "created_at");

-- Defence-in-Depth Row-Level Security (RLS)
ALTER TABLE "assessments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "assessment_questions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "assessment_attempts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "certificates" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "notifications" ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation_assessments ON "assessments"
  USING (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id())
  WITH CHECK (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id());

CREATE POLICY tenant_isolation_assessment_questions ON "assessment_questions"
  USING (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id())
  WITH CHECK (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id());

CREATE POLICY tenant_isolation_assessment_attempts ON "assessment_attempts"
  USING (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id())
  WITH CHECK (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id());

CREATE POLICY tenant_isolation_certificates ON "certificates"
  USING (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id())
  WITH CHECK (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id());

CREATE POLICY tenant_isolation_notifications ON "notifications"
  USING (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id())
  WITH CHECK (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id());
