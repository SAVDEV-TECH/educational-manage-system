import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { PERMISSIONS, type NotificationFeedView, type NotificationView } from "@edu/types";
import { ok } from "../../core/envelope.js";
import { requirePermission } from "../../core/rbac.js";
import type { NotificationRecord, PlatformStores } from "../../repositories/contracts.js";

function toNotificationView(n: NotificationRecord): NotificationView {
  return {
    id: n.id,
    tenantId: n.tenantId,
    userId: n.userId,
    type: n.type,
    title: n.title,
    body: n.body,
    metadata: n.metadata,
    readAt: n.readAt ? n.readAt.toISOString() : null,
    createdAt: n.createdAt.toISOString(),
  };
}

export function registerNotificationRoutes(
  app: FastifyInstance,
  stores: PlatformStores,
  resolveTenant: (req: never) => Promise<void>,
) {
  app.get(
    "/notifications",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.TENANT_READ)] },
    async (request, reply) => {
      const rows = await stores.notifications.listForUser(
        request.tenantCtx!.tenant.id,
        request.auth!.userId,
        50,
      );
      const feed: NotificationFeedView = {
        unreadCount: rows.filter((r) => !r.readAt).length,
        items: rows.map(toNotificationView),
      };
      return reply.send(ok(feed));
    },
  );

  app.post(
    "/notifications/:id/read",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.TENANT_READ)] },
    async (request, reply) => {
      const params = z.object({ id: z.string().uuid() }).parse(request.params);
      const updated = await stores.notifications.markRead(
        request.tenantCtx!.tenant.id,
        request.auth!.userId,
        params.id,
      );
      return reply.send(ok(toNotificationView(updated)));
    },
  );

  app.post(
    "/notifications/read-all",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.TENANT_READ)] },
    async (request, reply) => {
      const markedCount = await stores.notifications.markAllRead(
        request.tenantCtx!.tenant.id,
        request.auth!.userId,
      );
      return reply.send(ok({ markedCount }));
    },
  );
}
