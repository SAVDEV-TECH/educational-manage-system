import type { FastifyRequest } from "fastify";
import { ERROR_CODES, type PermissionCode, type PlatformRole } from "@edu/types";
import { AppError, ForbiddenError, UnauthorizedError } from "./errors.js";
import { computePermissions, hasPrivilegedRole } from "./tenant-context.js";

export interface RbacOptions {
  requireMfaIfEnabled?: boolean;
}

export function requireAuth(request: FastifyRequest) {
  if (!request.auth) {
    throw new UnauthorizedError("Authentication required");
  }
  return request.auth;
}

export function requirePlatformRole(...allowed: PlatformRole[]) {
  return async function checkPlatformRole(request: FastifyRequest) {
    const auth = requireAuth(request);
    const matches = auth.platformRoles.some((r) => allowed.includes(r));
    if (!matches) {
      throw new ForbiddenError("Platform administrator privileges required");
    }
    if (auth.mfaEnabled && !auth.mfaVerified) {
      throw new AppError(403, ERROR_CODES.MFA_REQUIRED, "MFA verification required for privileged role");
    }
  };
}

export function requirePermission(permission: PermissionCode, options: RbacOptions = {}) {
  return async function checkPermission(request: FastifyRequest) {
    const auth = requireAuth(request);
    if (!request.tenantCtx) {
      throw new ForbiddenError("Tenant context not resolved");
    }

    if (options.requireMfaIfEnabled !== false && auth.mfaEnabled && hasPrivilegedRole(auth, request.tenantCtx)) {
      if (!auth.mfaVerified) {
        throw new AppError(403, ERROR_CODES.MFA_REQUIRED, "MFA verification required for privileged operation");
      }
    }

    if (!request.tenantCtx.permissions.has(permission)) {
      throw new ForbiddenError(`Missing required permission: ${permission}`);
    }
  };
}

export function requireAnyPermission(permissions: readonly PermissionCode[]) {
  return async function checkAnyPermission(request: FastifyRequest) {
    const auth = requireAuth(request);
    const activePerms = request.tenantCtx
      ? request.tenantCtx.permissions
      : computePermissions(auth.platformRoles, []);

    const allowed = permissions.some((p) => activePerms.has(p));
    if (!allowed) {
      throw new ForbiddenError("Insufficient permissions for this resource");
    }
  };
}
