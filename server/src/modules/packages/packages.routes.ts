import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  createPackageSchema,
  PERMISSIONS,
  updatePackageSchema,
  type LearningPackageView,
} from "@edu/types";
import { ok } from "../../core/envelope.js";
import { NotFoundError, ValidationError } from "../../core/errors.js";
import { requirePermission } from "../../core/rbac.js";
import { requireTenantWritable } from "../../core/tenant-context.js";
import type { LearningPackageRecord, PlatformStores } from "../../repositories/contracts.js";

function toPackageView(p: LearningPackageRecord): LearningPackageView {
  return {
    id: p.id,
    tenantId: p.tenantId,
    name: p.name,
    slug: p.slug,
    description: p.description,
    priceKobo: p.priceKobo,
    currency: p.currency,
    accessMode: p.accessMode,
    durationDays: p.durationDays,
    cohortStartAt: p.cohortStartAt ? p.cohortStartAt.toISOString() : null,
    cohortEndAt: p.cohortEndAt ? p.cohortEndAt.toISOString() : null,
    isActive: p.isActive,
    courseIds: p.courseIds,
    courses: p.courses,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

export function registerPackageRoutes(
  app: FastifyInstance,
  stores: PlatformStores,
  resolveTenant: (req: never) => Promise<void>,
) {
  app.get(
    "/packages",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.TENANT_READ)] },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      const canManage = tenantCtx.permissions.has(PERMISSIONS.PACKAGES_MANAGE);
      const packages = await stores.commercial.listPackagesForTenant(tenantCtx.tenant.id, {
        activeOnly: !canManage,
      });
      return reply.send(ok(packages.map(toPackageView)));
    },
  );

  app.get(
    "/packages/:id",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.TENANT_READ)] },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      const params = z.object({ id: z.string().uuid() }).parse(request.params);
      const pkg = await stores.commercial.findPackageByIdForTenant(tenantCtx.tenant.id, params.id);
      if (!pkg) {
        throw new NotFoundError("Learning package not found");
      }
      if (!pkg.isActive && !tenantCtx.permissions.has(PERMISSIONS.PACKAGES_MANAGE)) {
        throw new NotFoundError("Learning package not found");
      }
      return reply.send(ok(toPackageView(pkg)));
    },
  );

  app.post(
    "/packages",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.PACKAGES_MANAGE)] },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      requireTenantWritable(tenantCtx.tenant.status);

      const input = createPackageSchema.parse(request.body);
      const pkg = await stores.commercial.createPackage({
        tenantId: tenantCtx.tenant.id,
        name: input.name,
        slug: input.slug,
        description: input.description ?? null,
        priceKobo: input.priceKobo,
        accessMode: input.accessMode,
        durationDays: input.accessMode === "ROLLING_DAYS" ? (input.durationDays ?? null) : null,
        cohortStartAt:
          input.accessMode === "FIXED_COHORT" && input.cohortStartAt
            ? new Date(input.cohortStartAt)
            : null,
        cohortEndAt:
          input.accessMode === "FIXED_COHORT" && input.cohortEndAt
            ? new Date(input.cohortEndAt)
            : null,
        courseIds: input.courseIds,
        isActive: input.isActive,
      });

      await stores.audit.append({
        tenantId: tenantCtx.tenant.id,
        actorUserId: request.auth!.userId,
        action: "packages.created",
        resourceType: "learning_package",
        resourceId: pkg.id,
        metadata: {
          slug: pkg.slug,
          priceKobo: pkg.priceKobo,
          accessMode: pkg.accessMode,
          courseCount: pkg.courseIds.length,
        },
        ipAddress: request.ip,
      });

      return reply.status(201).send(ok(toPackageView(pkg)));
    },
  );

  app.patch(
    "/packages/:id",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.PACKAGES_MANAGE)] },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      requireTenantWritable(tenantCtx.tenant.status);

      const params = z.object({ id: z.string().uuid() }).parse(request.params);
      const existing = await stores.commercial.findPackageByIdForTenant(
        tenantCtx.tenant.id,
        params.id,
      );
      if (!existing) {
        throw new NotFoundError("Learning package not found");
      }

      const input = updatePackageSchema.parse(request.body);
      const nextMode = input.accessMode ?? existing.accessMode;
      const nextDuration =
        input.durationDays !== undefined ? input.durationDays : existing.durationDays;
      const nextCohortStart =
        input.cohortStartAt !== undefined
          ? input.cohortStartAt
            ? new Date(input.cohortStartAt)
            : null
          : existing.cohortStartAt;
      const nextCohortEnd =
        input.cohortEndAt !== undefined
          ? input.cohortEndAt
            ? new Date(input.cohortEndAt)
            : null
          : existing.cohortEndAt;

      if (nextMode === "ROLLING_DAYS" && !nextDuration) {
        throw new ValidationError("durationDays is required for ROLLING_DAYS packages");
      }
      if (nextMode === "FIXED_COHORT") {
        if (!nextCohortStart || !nextCohortEnd) {
          throw new ValidationError(
            "cohortStartAt and cohortEndAt are required for FIXED_COHORT packages",
          );
        }
        if (nextCohortEnd.getTime() <= nextCohortStart.getTime()) {
          throw new ValidationError("cohortEndAt must be after cohortStartAt");
        }
      }

      const updated = await stores.commercial.updatePackage(tenantCtx.tenant.id, params.id, {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.priceKobo !== undefined ? { priceKobo: input.priceKobo } : {}),
        ...(input.accessMode !== undefined ? { accessMode: input.accessMode } : {}),
        ...(input.durationDays !== undefined ? { durationDays: input.durationDays } : {}),
        ...(input.cohortStartAt !== undefined ? { cohortStartAt: nextCohortStart } : {}),
        ...(input.cohortEndAt !== undefined ? { cohortEndAt: nextCohortEnd } : {}),
        ...(input.courseIds !== undefined ? { courseIds: input.courseIds } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      });

      await stores.audit.append({
        tenantId: tenantCtx.tenant.id,
        actorUserId: request.auth!.userId,
        action: "packages.updated",
        resourceType: "learning_package",
        resourceId: updated.id,
        metadata: input as Record<string, unknown>,
        ipAddress: request.ip,
      });

      return reply.send(ok(toPackageView(updated)));
    },
  );
}
