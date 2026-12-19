import { z } from "zod";
import { TENANT_ROLES, type TenantRole } from "./rbac.js";

export const TENANT_STATUSES = ["ACTIVE", "SOFT_FROZEN", "SUSPENDED"] as const;
export type TenantStatus = (typeof TENANT_STATUSES)[number];

export const MEMBERSHIP_STATUSES = ["ACTIVE", "INVITED", "SUSPENDED"] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export const INVITATION_STATUSES = ["PENDING", "ACCEPTED", "REVOKED", "EXPIRED"] as const;
export type InvitationStatus = (typeof INVITATION_STATUSES)[number];

const safeHttpUrlSchema = z
  .string()
  .trim()
  .url("Enter a valid URL")
  .max(500)
  .refine(
    (value) => value.startsWith("https://") || value.startsWith("http://"),
    "Only http:// and https:// URLs are allowed",
  );

const hexColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, "Use a 6-digit hex color like #0f172a");

export const createTenantSchema = z.object({
  name: z.string().min(2).max(120).transform((v) => v.trim()),
  slug: z
    .string()
    .min(3)
    .max(50)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Lowercase alphanumeric and hyphens only"),
  timezone: z.string().min(3).max(64).default("Africa/Lagos"),
  currency: z.literal("NGN").default("NGN"),
  planCode: z.enum(["starter", "growth", "professional", "enterprise"]).default("starter"),
});

export type CreateTenantInput = z.infer<typeof createTenantSchema>;

export const updateTenantBrandingSchema = z.object({
  logoUrl: safeHttpUrlSchema.nullable().optional(),
  primaryColor: hexColorSchema.optional(),
  accentColor: hexColorSchema.optional(),
  tagline: z
    .string()
    .max(160)
    .transform((v) => v.trim())
    .nullable()
    .optional(),
});

export type UpdateTenantBrandingInput = z.infer<typeof updateTenantBrandingSchema>;

export const updateTenantSchema = z.object({
  name: z.string().min(2).max(120).transform((v) => v.trim()).optional(),
  timezone: z.string().min(3).max(64).optional(),
  supportEmail: z.string().email().nullable().optional(),
  requireOfflineMakerChecker: z.boolean().optional(),
  allowMinorSelfSignup: z.boolean().optional(),
  paystackSubaccountCode: z
    .string()
    .trim()
    .regex(/^ACCT_[a-zA-Z0-9]+$/, "Use a valid Paystack subaccount code (ACCT_...)")
    .nullable()
    .optional(),
  branding: updateTenantBrandingSchema.optional(),
});

export type UpdateTenantInput = z.infer<typeof updateTenantSchema>;

export const platformUpdateTenantStatusSchema = z.object({
  status: z.enum(TENANT_STATUSES),
  reason: z.string().min(3).max(500).transform((v) => v.trim()),
  gracePeriodDays: z.number().int().min(0).max(90).optional(),
});

export type PlatformUpdateTenantStatusInput = z.infer<typeof platformUpdateTenantStatusSchema>;

export const inviteUserSchema = z.object({
  email: z.string().email().transform((v) => v.trim().toLowerCase()),
  fullName: z.string().min(2).max(120).optional(),
  roles: z.array(z.enum(TENANT_ROLES)).min(1),
});

export type InviteUserInput = z.infer<typeof inviteUserSchema>;

export const acceptInvitationSchema = z.object({
  token: z.string().min(16),
});

export type AcceptInvitationInput = z.infer<typeof acceptInvitationSchema>;

export const updateMemberRolesSchema = z.object({
  roles: z.array(z.enum(TENANT_ROLES)).min(1),
});

export type UpdateMemberRolesInput = z.infer<typeof updateMemberRolesSchema>;

export const updateMemberStatusSchema = z.object({
  status: z.enum(["ACTIVE", "SUSPENDED"]),
});

export type UpdateMemberStatusInput = z.infer<typeof updateMemberStatusSchema>;

export const createGuardianLinkSchema = z.object({
  childUserId: z.string().uuid(),
  relationship: z.enum(["PARENT", "GUARDIAN"]),
  consentGranted: z.boolean(),
});

export type CreateGuardianLinkInput = z.infer<typeof createGuardianLinkSchema>;

export const adminCreateGuardianLinkSchema = createGuardianLinkSchema.extend({
  guardianUserId: z.string().uuid(),
});

export type AdminCreateGuardianLinkInput = z.infer<typeof adminCreateGuardianLinkSchema>;

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const auditLogQuerySchema = paginationQuerySchema.extend({
  action: z.string().trim().min(1).max(120).optional(),
  resourceType: z.string().trim().min(1).max(80).optional(),
  actorUserId: z.string().uuid().optional(),
  tenantId: z.string().uuid().optional(),
  search: z.string().trim().min(1).max(120).optional(),
});

export type AuditLogQueryInput = z.infer<typeof auditLogQuerySchema>;

export const platformTenantListQuerySchema = paginationQuerySchema.extend({
  status: z.enum(TENANT_STATUSES).optional(),
  search: z.string().trim().min(1).max(120).optional(),
});

export type PlatformTenantListQueryInput = z.infer<typeof platformTenantListQuerySchema>;

export interface TenantBranding {
  logoUrl: string | null;
  primaryColor: string;
  accentColor: string;
  tagline: string | null;
}

export interface TenantView {
  id: string;
  name: string;
  slug: string;
  status: TenantStatus;
  currency: "NGN";
  timezone: string;
  supportEmail: string | null;
  requireOfflineMakerChecker: boolean;
  gracePeriodDays: number;
  allowMinorSelfSignup: boolean;
  paystackSubaccountCode: string | null;
  branding: TenantBranding;
  createdAt: string;
}

export interface TenantWithRolesView extends TenantView {
  roles: TenantRole[];
}

export interface TenantOverviewView {
  tenant: TenantView;
  memberCount: number;
  activeMemberCount: number;
  suspendedMemberCount: number;
  pendingInvitationCount: number;
  courseCount: number;
  guardianLinkCount: number;
  recentAuditCount: number;
}

export interface TenantMemberView {
  userId: string;
  email: string;
  fullName: string;
  roles: TenantRole[];
  status: MembershipStatus;
  joinedAt: string;
}

export interface InvitationView {
  id: string;
  tenantId: string;
  email: string;
  fullName: string | null;
  roleCodes: TenantRole[];
  invitedByUserId: string;
  status: InvitationStatus;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface GuardianLinkView {
  id: string;
  guardianUserId: string;
  guardianEmail: string;
  guardianFullName: string;
  childUserId: string;
  childEmail: string;
  childFullName: string;
  relationship: "PARENT" | "GUARDIAN";
  status: string;
  createdAt: string;
}

export interface LinkedChildView {
  childUserId: string;
  email: string;
  fullName: string;
  relationship: "PARENT" | "GUARDIAN";
}

export interface AuditLogView {
  id: string;
  tenantId: string | null;
  actorUserId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  metadata: Record<string, unknown>;
  ipAddress: string | null;
  createdAt: string;
}

export interface PlatformTenantSummaryView extends TenantView {
  planCode: string | null;
  subscriptionStatus: string | null;
  memberCount: number;
  courseCount: number;
  pendingInvitationCount: number;
}

export interface PlatformOverviewView {
  totalTenants: number;
  activeTenants: number;
  softFrozenTenants: number;
  suspendedTenants: number;
  totalUsers: number;
  totalCourses: number;
  recentAuditCount: number;
}
