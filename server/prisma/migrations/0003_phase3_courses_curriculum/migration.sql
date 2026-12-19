-- Phase 3: Course & Curriculum Management + PostgreSQL RLS

CREATE TYPE "CourseLevel" AS ENUM ('ALL_LEVELS', 'BEGINNER', 'INTERMEDIATE', 'ADVANCED');
CREATE TYPE "LessonContentType" AS ENUM ('VIDEO', 'ARTICLE', 'RESOURCE', 'QUIZ_PLACEHOLDER');
CREATE TYPE "VideoProvider" AS ENUM ('CLOUDFLARE_STREAM', 'EXTERNAL');
CREATE TYPE "MediaStorageProvider" AS ENUM ('CLOUDFLARE_R2', 'CLOUDFLARE_STREAM');

ALTER TABLE "courses"
  ADD COLUMN IF NOT EXISTS "category" VARCHAR(64),
  ADD COLUMN IF NOT EXISTS "level" "CourseLevel" NOT NULL DEFAULT 'ALL_LEVELS',
  ADD COLUMN IF NOT EXISTS "thumbnail_url" TEXT,
  ADD COLUMN IF NOT EXISTS "estimated_duration_minutes" INTEGER,
  ADD COLUMN IF NOT EXISTS "published_at" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "scheduled_publish_at" TIMESTAMPTZ;

CREATE TABLE "course_modules" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" UUID NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "course_id" UUID NOT NULL REFERENCES "courses"("id") ON DELETE CASCADE,
  "title" VARCHAR(160) NOT NULL,
  "description" TEXT,
  "position" INTEGER NOT NULL DEFAULT 0,
  "is_published" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX "course_modules_tenant_course_pos_idx" ON "course_modules"("tenant_id", "course_id", "position");

CREATE TABLE "course_lessons" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" UUID NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "course_id" UUID NOT NULL REFERENCES "courses"("id") ON DELETE CASCADE,
  "module_id" UUID NOT NULL REFERENCES "course_modules"("id") ON DELETE CASCADE,
  "title" VARCHAR(160) NOT NULL,
  "content_type" "LessonContentType" NOT NULL DEFAULT 'VIDEO',
  "summary" TEXT,
  "body_markdown" TEXT,
  "duration_minutes" INTEGER,
  "is_free_preview" BOOLEAN NOT NULL DEFAULT false,
  "position" INTEGER NOT NULL DEFAULT 0,
  "video_provider" "VideoProvider",
  "stream_video_uid" VARCHAR(128),
  "video_playback_url" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX "course_lessons_tenant_module_pos_idx" ON "course_lessons"("tenant_id", "module_id", "position");
CREATE INDEX "course_lessons_tenant_course_idx" ON "course_lessons"("tenant_id", "course_id");

CREATE TABLE "lesson_attachments" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" UUID NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "course_id" UUID NOT NULL REFERENCES "courses"("id") ON DELETE CASCADE,
  "lesson_id" UUID NOT NULL REFERENCES "course_lessons"("id") ON DELETE CASCADE,
  "title" VARCHAR(160) NOT NULL,
  "file_name" VARCHAR(255) NOT NULL,
  "mime_type" VARCHAR(120) NOT NULL,
  "size_bytes" INTEGER NOT NULL,
  "storage_provider" "MediaStorageProvider" NOT NULL DEFAULT 'CLOUDFLARE_R2',
  "storage_key" VARCHAR(500) NOT NULL,
  "public_url" TEXT,
  "uploaded_by_user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX "lesson_attachments_tenant_lesson_idx" ON "lesson_attachments"("tenant_id", "lesson_id");

-- Defence-in-Depth Row-Level Security (RLS)
ALTER TABLE "course_modules" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "course_lessons" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "lesson_attachments" ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation_course_modules ON "course_modules"
  USING (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id())
  WITH CHECK (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id());

CREATE POLICY tenant_isolation_course_lessons ON "course_lessons"
  USING (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id())
  WITH CHECK (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id());

CREATE POLICY tenant_isolation_lesson_attachments ON "lesson_attachments"
  USING (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id())
  WITH CHECK (is_rls_bypassed() OR "tenant_id" = current_app_tenant_id());
