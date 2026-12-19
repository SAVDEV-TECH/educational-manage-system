import type { FastifyRequest } from "fastify";
import {
  DEFAULT_ROLE_PERMISSIONS,
  ERROR_CODES,
  PRIVILEGED_MFA_ROLES,
  type PermissionCode,
  type PlatformRole,
  type TenantRole,
  type TenantStatus,
} from "@edu/types";
import type { PlatformStores, TenantRecord } from "../repositories/contracts.js";
import { AppError, ForbiddenError, UnauthorizedError } from "./errors.js";

export interface AuthContext {
  userId: string;
  sessionId: string;
  email: string;
  fullName: string;
  isMinor: boolean;
  mfaEnabled: boolean;
  mfaVerified: boolean;
  platformRoles: PlatformRole[];
}

export interface TenantContext {
  tenant: TenantRecord;
  membershipId: string;
  roles: TenantRole[];
  permissions: Set<PermissionCode>;
}

declare module "fastify" {
  interface FastifyRequest {
    auth?: AuthContext;
    tenantCtx?: TenantContext;
  }
}

export function computePermissions(
  platformRoles: readonly PlatformRole[],
  tenantRoles: readonly TenantRole[],
): Set<PermissionCode> {
  const perms = new Set<PermissionCode>();
  for (const role of platformRoles) {
    for (const p of DEFAULT_ROLE_PERMISSIONS[role]) perms.add(p);
  }
  for (const role of tenantRoles) {
    for (const p of DEFAULT_ROLE_PERMISSIONS[role]) perms.add(p);
  }
  return perms;
}

export function extractTenantLookup(request: FastifyRequest): { tenantId?: string; slug?: string } {
  const headerId = request.headers["x-tenant-id"];
  if (typeof headerId === "string" && headerId.trim().length > 0) {
    return { tenantId: headerId.trim() };
  }
  const headerSlug = request.headers["x-tenant-slug"];
  if (typeof headerSlug === "string" && headerSlug.trim().length > 0) {
    return { slug: headerSlug.trim().toLowerCase() };
  }
  return {};
}

/**
 * Resolves tenant context STRICTLY from the authenticated user's verified membership.
 * Never grants access from a client-supplied tenant ID alone.
 */
export function buildTenantMiddleware(stores: PlatformStores) {
  return async function resolveTenantContext(request: FastifyRequest) {
    if (!request.auth) {
      throw new UnauthorizedError("Authentication required");
    }

    const lookup = extractTenantLookup(request);
    if (!lookup.tenantId && !lookup.slug) {
      throw new AppError(
        400,
        ERROR_CODES.TENANT_REQUIRED,
        "Tenant context header (X-Tenant-Slug or X-Tenant-Id) is required",
      );
    }

    const tenant = lookup.tenantId
      ? await stores.tenants.findById(lookup.tenantId)
      : await stores.tenants.findBySlug(lookup.slug!);

    if (!tenant) {
      // Return 403 rather than 404 so unprivileged users cannot probe tenant existence
      throw new ForbiddenError("Access to requested tenant denied", ERROR_CODES.TENANT_ACCESS_DENIED);
    }

    if (tenant.status === "SUSPENDED") {
      throw new AppError(403, ERROR_CODES.TENANT_SUSPENDED, "This institution is suspended");
    }

    const membership = await stores.tenants.findMembership(tenant.id, request.auth.userId);
    if (!membership || membership.status !== "ACTIVE") {
      await stores.audit.append({
        tenantId: tenant.id,
        actorUserId: request.auth.userId,
        action: "security.cross_tenant_attempt_blocked",
        resourceType: "tenant",
        resourceId: tenant.id,
        metadata: { reason: "no_active_membership" },
        ipAddress: request.ip,
      });
      throw new ForbiddenError("Access to requested tenant denied", ERROR_CODES.TENANT_ACCESS_DENIED);
    }

    request.tenantCtx = {
      tenant,
      membershipId: membership.id,
      roles: membership.roles,
      permissions: computePermissions(request.auth.platformRoles, membership.roles),
    };
  };
}

export function requireTenantWritable(status: TenantStatus) {
  if (status === "SOFT_FROZEN") {
    throw new AppError(
      403,
      ERROR_CODES.TENANT_SOFT_FROZEN,
      "Institution subscription is in soft-freeze mode; authoring and new enrolments are paused",
    );
  }
  if (status === "SUSPENDED") {
    throw new AppError(403, ERROR_CODES.TENANT_SUSPENDED, "Institution is suspended");
  }
}

export function hasPrivilegedRole(auth: AuthContext, tenantCtx?: TenantContext): boolean {
  for (const r of auth.platformRoles) {
    if (PRIVILEGED_MFA_ROLES.has(r)) return true;
  }
  if (tenantCtx) {
    for (const r of tenantCtx.roles) {
      if (PRIVILEGED_MFA_ROLES.has(r)) return true;
    }
  }
  return false;
}
