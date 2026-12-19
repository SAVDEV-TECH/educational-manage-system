import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  entitlementListQuerySchema,
  PERMISSIONS,
  type CourseEnrolmentView,
  type EntitlementSweepResultView,
  type EntitlementView,
} from "@edu/types";
import { ok } from "../../core/envelope.js";
import { requireAnyPermission, requirePermission, requirePlatformRole } from "../../core/rbac.js";
import type {
  CourseEnrolmentRecord,
  EntitlementRecord,
  PlatformStores,
} from "../../repositories/contracts.js";

function toEntitlementView(e: EntitlementRecord): EntitlementView {
  return {
    id: e.id,
    tenantId: e.tenantId,
    userId: e.userId,
    userEmail: e.userEmail,
    userFullName: e.userFullName,
    packageId: e.packageId,
    packageName: e.packageName,
    status: e.status,
    startsAt: e.startsAt.toISOString(),
    expiresAt: e.expiresAt.toISOString(),
    lastPaymentId: e.lastPaymentId,
    revokedAt: e.revokedAt ? e.revokedAt.toISOString() : null,
    revokedReason: e.revokedReason,
    courseIds: e.courseIds,
    createdAt: e.createdAt.toISOString(),
    updatedAt: e.updatedAt.toISOString(),
  };
}

function toEnrolmentView(enr: CourseEnrolmentRecord): CourseEnrolmentView {
  return {
    id: enr.id,
    tenantId: enr.tenantId,
    userId: enr.userId,
    courseId: enr.courseId,
    courseTitle: enr.courseTitle,
    courseSlug: enr.courseSlug,
    entitlementId: enr.entitlementId,
    status: enr.status,
    enrolledAt: enr.enrolledAt.toISOString(),
    expiresAt: enr.expiresAt.toISOString(),
    revokedAt: enr.revokedAt ? enr.revokedAt.toISOString() : null,
  };
}

export async function runEntitlementExpirySweep(
  stores: PlatformStores,
  options: { tenantId?: string; now?: Date; actorUserId?: string | null; ipAddress?: string | null } = {},
): Promise<EntitlementSweepResultView> {
  const now = options.now ?? new Date();
  const result = await stores.commercial.sweepExpiredEntitlements({
    tenantId: options.tenantId,
    now,
  });

  if (result.expiredEntitlementCount > 0 || result.expiredEnrolmentCount > 0) {
    await stores.audit.append({
      tenantId: options.tenantId ?? null,
      actorUserId: options.actorUserId ?? null,
      action: "entitlements.expiry_sweep_completed",
      resourceType: "entitlement",
      resourceId: options.tenantId ?? null,
      metadata: {
        expiredEntitlementCount: result.expiredEntitlementCount,
        expiredEnrolmentCount: result.expiredEnrolmentCount,
        sweptAt: now.toISOString(),
      },
      ipAddress: options.ipAddress ?? null,
    });
  }

  return {
    ...result,
    sweptAt: now.toISOString(),
  };
}

export function registerEntitlementRoutes(
  app: FastifyInstance,
  stores: PlatformStores,
  resolveTenant: (req: never) => Promise<void>,
) {
  app.get(
    "/entitlements",
    {
      preHandler: [
        resolveTenant as never,
        requireAnyPermission([PERMISSIONS.PAYMENTS_READ, PERMISSIONS.PACKAGES_MANAGE]),
      ],
    },
    async (request, reply) => {
      const query = entitlementListQuerySchema.parse(request.query ?? {});
      const list = await stores.commercial.listEntitlementsForTenant(
        request.tenantCtx!.tenant.id,
        query,
      );
      return reply.send(ok(list.map(toEntitlementView)));
    },
  );

  app.get(
    "/entitlements/mine",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.TENANT_READ)] },
    async (request, reply) => {
      const list = await stores.commercial.listEntitlementsForTenant(request.tenantCtx!.tenant.id, {
        userId: request.auth!.userId,
      });
      return reply.send(ok(list.map(toEntitlementView)));
    },
  );

  app.get(
    "/enrolments/mine",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.TENANT_READ)] },
    async (request, reply) => {
      const list = await stores.commercial.listEnrolmentsForUser(
        request.tenantCtx!.tenant.id,
        request.auth!.userId,
      );
      return reply.send(ok(list.map(toEnrolmentView)));
    },
  );

  app.post(
    "/entitlements/sweep-expired",
    {
      preHandler: [
        resolveTenant as never,
        requireAnyPermission([PERMISSIONS.PAYMENTS_READ, PERMISSIONS.PACKAGES_MANAGE]),
      ],
    },
    async (request, reply) => {
      const body = z
        .object({ asOf: z.string().datetime().optional() })
        .parse(request.body ?? {});
      const summary = await runEntitlementExpirySweep(stores, {
        tenantId: request.tenantCtx!.tenant.id,
        now: body.asOf ? new Date(body.asOf) : new Date(),
        actorUserId: request.auth!.userId,
        ipAddress: request.ip,
      });
      return reply.send(ok(summary));
    },
  );

  app.post(
    "/platform/entitlements/sweep-expired",
    { preHandler: [requirePlatformRole("SUPER_ADMIN")] },
    async (request, reply) => {
      const body = z
        .object({ asOf: z.string().datetime().optional() })
        .parse(request.body ?? {});
      const summary = await runEntitlementExpirySweep(stores, {
        now: body.asOf ? new Date(body.asOf) : new Date(),
        actorUserId: request.auth!.userId,
        ipAddress: request.ip,
      });
      return reply.send(ok(summary));
    },
  );
}
