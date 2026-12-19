-- Phase 5: Student Learning Progress & Guardian Oversight + PostgreSQL RLS

CREATE TYPE "LessonProgressStatus" AS ENUM ('NOT_STARTED', 'IN_PROGRESS', 'COMPLETED');

CREATE TABLE "lesson_progress" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" UUID NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "course_id" UUID NOT NULL REFERENCES "courses"("id") ON DELETE CASCADE,
  "lesson_id" UUID NOT NULL REFERENCES "course_lessons"("id") ON DELETE CASCADE,
  "status" "LessonProgressStatus" NOT NULL DEFAULT 'IN_PROGRESS',
  "watched_seconds" INTEGER NOT NULL DEFAULT 0,
  "last_position_seconds" INTEGER NOT NULL DEFAULT 0,
  "completion_percent" INTEGER NOT NULL DEFAULT 0,
  "completed_at" TIMESTAMPTZ,
  "last_accessed_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE ("tenant_id", "user_id", "lesson_id")
);
CREATE INDEX "lesson_progress_tenant_user_course_idx" ON "lesson_progress"("tenant_id", "user_id", "course_id");
CREATE INDEX "lesson_progress_tenant_user_accessed_idx" ON "lesson_progress"("tenant_id", "user_id", "last_accessed_at");

-- Defence-in-Depth Row-Level Security (RLS)
ALTER TABLE "lesson_progress" ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation_lesson_progress ON "lesson_progress"
  USING (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id())
  WITH CHECK (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id());
