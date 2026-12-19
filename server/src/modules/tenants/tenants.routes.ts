import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  createTenantSchema,
  PERMISSIONS,
  platformTenantListQuerySchema,
  platformUpdateTenantStatusSchema,
  updateTenantSchema,
  type PaginationMeta,
  type PlatformOverviewView,
  type PlatformTenantSummaryView,
  type TenantOverviewView,
  type TenantView,
} from "@edu/types";
import { ok } from "../../core/envelope.js";
import { NotFoundError } from "../../core/errors.js";
import { requireAuth, requirePermission, requirePlatformRole } from "../../core/rbac.js";
import { requireTenantWritable } from "../../core/tenant-context.js";
import type {
  PlatformStores,
  PlatformTenantSummaryRecord,
  TenantPatch,
  TenantRecord,
} from "../../repositories/contracts.js";

function toTenantView(t: TenantRecord): TenantView {
  return {
    id: t.id,
    name: t.name,
    slug: t.slug,
    status: t.status,
    currency: t.currency,
    timezone: t.timezone,
    supportEmail: t.supportEmail,
    requireOfflineMakerChecker: t.requireOfflineMakerChecker,
    gracePeriodDays: t.gracePeriodDays,
    allowMinorSelfSignup: t.allowMinorSelfSignup,
    paystackSubaccountCode: t.paystackSubaccountCode,
    branding: {
      logoUrl: t.logoUrl,
      primaryColor: t.primaryColor,
      accentColor: t.accentColor,
      tagline: t.tagline,
    },
    createdAt: t.createdAt.toISOString(),
  };
}

function toPlatformTenantSummary(s: PlatformTenantSummaryRecord): PlatformTenantSummaryView {
  return {
    ...toTenantView(s.tenant),
    planCode: s.planCode,
    subscriptionStatus: s.subscriptionStatus,
    memberCount: s.memberCount,
    courseCount: s.courseCount,
    pendingInvitationCount: s.pendingInvitationCount,
  };
}

export function registerTenantRoutes(
  app: FastifyInstance,
  stores: PlatformStores,
  resolveTenant: (req: never) => Promise<void>,
) {
  app.post("/tenants", async (request, reply) => {
    const auth = requireAuth(request);
    const input = createTenantSchema.parse(request.body);

    const tenant = await stores.tenants.createTenantWithOwner({
      name: input.name,
      slug: input.slug,
      timezone: input.timezone,
      ownerUserId: auth.userId,
      planCode: input.planCode,
    });

    await stores.audit.append({
      tenantId: tenant.id,
      actorUserId: auth.userId,
      action: "tenant.created",
      resourceType: "tenant",
      resourceId: tenant.id,
      metadata: { slug: tenant.slug, planCode: input.planCode },
      ipAddress: request.ip,
    });

    return reply.status(201).send(ok(toTenantView(tenant)));
  });

  app.get("/tenants/mine", async (request, reply) => {
    const auth = requireAuth(request);
    const list = await stores.tenants.listMembershipsForUser(auth.userId);
    return reply.send(
      ok(
        list.map(({ tenant, membership }) => ({
          ...toTenantView(tenant),
          roles: membership.roles,
        })),
      ),
    );
  });

  app.get(
    "/tenants/current",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.TENANT_READ)] },
    async (request, reply) => {
      return reply.send(ok(toTenantView(request.tenantCtx!.tenant)));
    },
  );

  app.get(
    "/tenants/current/overview",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.TENANT_READ)] },
    async (request, reply) => {
      const tenant = request.tenantCtx!.tenant;
      const stats = await stores.tenants.getTenantStats(tenant.id);
      const overview: TenantOverviewView = {
        tenant: toTenantView(tenant),
        ...stats,
      };
      return reply.send(ok(overview));
    },
  );

  app.patch(
    "/tenants/current",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.TENANT_UPDATE)] },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      requireTenantWritable(tenantCtx.tenant.status);
      const input = updateTenantSchema.parse(request.body);

      const patch: TenantPatch = {};
      if (input.name !== undefined) patch.name = input.name;
      if (input.timezone !== undefined) patch.timezone = input.timezone;
      if (input.supportEmail !== undefined) patch.supportEmail = input.supportEmail;
      if (input.requireOfflineMakerChecker !== undefined) {
        patch.requireOfflineMakerChecker = input.requireOfflineMakerChecker;
      }
      if (input.allowMinorSelfSignup !== undefined) {
        patch.allowMinorSelfSignup = input.allowMinorSelfSignup;
      }
      if (input.paystackSubaccountCode !== undefined) {
        patch.paystackSubaccountCode = input.paystackSubaccountCode;
      }
      if (input.branding?.logoUrl !== undefined) patch.logoUrl = input.branding.logoUrl;
      if (input.branding?.primaryColor !== undefined) {
        patch.primaryColor = input.branding.primaryColor;
      }
      if (input.branding?.accentColor !== undefined) {
        patch.accentColor = input.branding.accentColor;
      }
      if (input.branding?.tagline !== undefined) patch.tagline = input.branding.tagline;

      const updated = await stores.tenants.updateTenant(tenantCtx.tenant.id, patch);

      await stores.audit.append({
        tenantId: tenantCtx.tenant.id,
        actorUserId: request.auth!.userId,
        action: "tenant.settings_updated",
        resourceType: "tenant",
        resourceId: tenantCtx.tenant.id,
        metadata: input as Record<string, unknown>,
        ipAddress: request.ip,
      });

      return reply.send(ok(toTenantView(updated)));
    },
  );

  app.get(
    "/platform/overview",
    { preHandler: [requirePlatformRole("SUPER_ADMIN", "SUPPORT_AGENT")] },
    async (_request, reply) => {
      const stats: PlatformOverviewView = await stores.tenants.getPlatformStats();
      return reply.send(ok(stats));
    },
  );

  app.get(
    "/platform/tenants",
    { preHandler: [requirePlatformRole("SUPER_ADMIN", "SUPPORT_AGENT")] },
    async (request, reply) => {
      const query = platformTenantListQuerySchema.parse(request.query ?? {});
      const { items, totalItems } = await stores.tenants.listAllTenants(query);
      const meta: PaginationMeta = {
        page: query.page,
        pageSize: query.pageSize,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / query.pageSize)),
      };
      return reply.send(ok(items.map(toPlatformTenantSummary), meta));
    },
  );

  app.get(
    "/platform/tenants/:id",
    { preHandler: [requirePlatformRole("SUPER_ADMIN", "SUPPORT_AGENT")] },
    async (request, reply) => {
      const params = z.object({ id: z.string().uuid() }).parse(request.params);
      const summary = await stores.tenants.getTenantSummary(params.id);
      if (!summary) {
        throw new NotFoundError("Tenant not found");
      }
      return reply.send(ok(toPlatformTenantSummary(summary)));
    },
  );

  app.post(
    "/tenants/:id/status",
    { preHandler: [requirePlatformRole("SUPER_ADMIN")] },
    async (request, reply) => {
      const params = z.object({ id: z.string().uuid() }).parse(request.params);
      const body = platformUpdateTenantStatusSchema.parse(request.body);

      const patch: TenantPatch = { status: body.status };
      if (body.gracePeriodDays !== undefined) {
        patch.gracePeriodDays = body.gracePeriodDays;
      }

      const updated = await stores.tenants.updateTenant(params.id, patch);

      await stores.audit.append({
        tenantId: updated.id,
        actorUserId: request.auth!.userId,
        action: "platform.tenant_status_changed",
        resourceType: "tenant",
        resourceId: updated.id,
        metadata: {
          status: body.status,
          reason: body.reason,
          ...(body.gracePeriodDays !== undefined ? { gracePeriodDays: body.gracePeriodDays } : {}),
        },
        ipAddress: request.ip,
      });

      return reply.send(ok(toTenantView(updated)));
    },
  );
}
