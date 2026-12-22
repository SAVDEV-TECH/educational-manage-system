import { z } from "zod";
import type { PlatformRole, TenantRole } from "./rbac.js";

export const registerSchema = z.object({
  email: z.string().email().max(255).transform((v) => v.trim().toLowerCase()),
  password: z.string().min(8).max(128),
  fullName: z.string().min(2).max(120).transform((v) => v.trim()),
  phone: z.string().min(7).max(24).optional(),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").optional(),
  guardianConsentToken: z.string().min(10).optional(),
  isMinorUnder13: z.boolean().optional(),
});

export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: z.string().email().transform((v) => v.trim().toLowerCase()),
  password: z.string().min(1),
  totpCode: z.string().regex(/^\d{6}$/).optional(),
});

export type LoginInput = z.infer<typeof loginSchema>;

export const refreshSchema = z.object({
  refreshToken: z.string().min(16).optional(),
});

export type RefreshInput = z.infer<typeof refreshSchema>;

export const verifyMfaSchema = z.object({
  code: z.string().regex(/^\d{6}$/, "6-digit TOTP code required"),
});

export type VerifyMfaInput = z.infer<typeof verifyMfaSchema>;

export const forgotPasswordSchema = z.object({
  email: z.string().email().max(255).transform((v) => v.trim().toLowerCase()),
});

export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z.object({
  token: z.string().min(16).max(256).transform((v) => v.trim()),
  newPassword: z.string().min(8).max(128),
});

export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8).max(128),
});

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const googleAuthSchema = z.object({
  idToken: z.string().min(20).max(8192),
  totpCode: z.string().regex(/^\d{6}$/).optional(),
});

export type GoogleAuthInput = z.infer<typeof googleAuthSchema>;

export interface AuthProvidersView {
  google: {
    enabled: boolean;
    clientId: string | null;
  };
}

export interface AuthenticatedTenantMembership {
  tenantId: string;
  tenantSlug: string;
  tenantName: string;
  tenantStatus: "ACTIVE" | "SOFT_FROZEN" | "SUSPENDED";
  roles: TenantRole[];
}

export interface AuthenticatedUserView {
  id: string;
  email: string;
  fullName: string;
  isMinor: boolean;
  mfaEnabled: boolean;
  platformRoles: PlatformRole[];
  memberships: AuthenticatedTenantMembership[];
}

export interface AuthTokenResponse {
  user: AuthenticatedUserView;
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
}
