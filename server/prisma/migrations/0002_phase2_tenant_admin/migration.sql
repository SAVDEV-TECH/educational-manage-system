-- Phase 2: Tenant Branding & Settings + Invitation Revocation

ALTER TABLE "tenant_settings"
  ADD COLUMN IF NOT EXISTS "logo_url" TEXT,
  ADD COLUMN IF NOT EXISTS "primary_color" VARCHAR(16) NOT NULL DEFAULT '#0f172a',
  ADD COLUMN IF NOT EXISTS "accent_color" VARCHAR(16) NOT NULL DEFAULT '#4f46e5',
  ADD COLUMN IF NOT EXISTS "tagline" VARCHAR(160);

ALTER TABLE "staff_invitations"
  ADD COLUMN IF NOT EXISTS "revoked_at" TIMESTAMP(3);
