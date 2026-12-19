import type { FastifyInstance } from "fastify";
import {
  auditLogQuerySchema,
  PERMISSIONS,
  type AuditLogView,
  type PaginationMeta,
} from "@edu/types";
import { ok } from "../../core/envelope.js";
import { requirePermission, requirePlatformRole } from "../../core/rbac.js";
import type { AuditLogRecord, PlatformStores } from "../../repositories/contracts.js";

function toAuditLogView(record: AuditLogRecord): AuditLogView {
  return {
    id: record.id,
    tenantId: record.tenantId,
    actorUserId: record.actorUserId,
    action: record.action,
    resourceType: record.resourceType,
    resourceId: record.resourceId,
    metadata: record.metadata,
    ipAddress: record.ipAddress,
    createdAt: record.createdAt.toISOString(),
  };
}

export function registerAuditRoutes(
  app: FastifyInstance,
  stores: PlatformStores,
  resolveTenant: (req: never) => Promise<void>,
) {
  app.get(
    "/audit-logs",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.AUDIT_TENANT_READ)] },
    async (request, reply) => {
      const query = auditLogQuerySchema.parse(request.query ?? {});
      const { items, totalItems } = await stores.audit.query({
        tenantId: request.tenantCtx!.tenant.id,
        action: query.action,
        resourceType: query.resourceType,
        actorUserId: query.actorUserId,
        search: query.search,
        page: query.page,
        pageSize: query.pageSize,
      });
      const meta: PaginationMeta = {
        page: query.page,
        pageSize: query.pageSize,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / query.pageSize)),
      };
      return reply.send(ok(items.map(toAuditLogView), meta));
    },
  );

  app.get(
    "/platform/audit-logs",
    { preHandler: [requirePlatformRole("SUPER_ADMIN", "SUPPORT_AGENT")] },
    async (request, reply) => {
      const query = auditLogQuerySchema.parse(request.query ?? {});
      const { items, totalItems } = await stores.audit.query({
        ...(query.tenantId ? { tenantId: query.tenantId } : {}),
        action: query.action,
        resourceType: query.resourceType,
        actorUserId: query.actorUserId,
        search: query.search,
        page: query.page,
        pageSize: query.pageSize,
      });
      const meta: PaginationMeta = {
        page: query.page,
        pageSize: query.pageSize,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / query.pageSize)),
      };
      return reply.send(ok(items.map(toAuditLogView), meta));
    },
  );
}
