import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  acceptInvitationSchema,
  adminCreateGuardianLinkSchema,
  inviteUserSchema,
  PERMISSIONS,
  updateMemberRolesSchema,
  updateMemberStatusSchema,
  type GuardianLinkView,
  type InvitationStatus,
  type InvitationView,
  type TenantMemberView,
} from "@edu/types";
import { generateOpaqueToken, sha256 } from "../../core/crypto.js";
import type { AppEnv } from "../../core/env.js";
import { ok } from "../../core/envelope.js";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../../core/errors.js";
import { requireAuth, requirePermission } from "../../core/rbac.js";
import { requireTenantWritable } from "../../core/tenant-context.js";
import { sendInvitationEmail, type EmailService } from "../../integrations/email.js";
import type { InvitationRecord, PlatformStores } from "../../repositories/contracts.js";

function computeInvitationStatus(inv: InvitationRecord): InvitationStatus {
  if (inv.acceptedAt) return "ACCEPTED";
  if (inv.revokedAt) return "REVOKED";
  if (inv.expiresAt.getTime() <= Date.now()) return "EXPIRED";
  return "PENDING";
}

function toInvitationView(inv: InvitationRecord): InvitationView {
  return {
    id: inv.id,
    tenantId: inv.tenantId,
    email: inv.email,
    fullName: inv.fullName,
    roleCodes: inv.roleCodes,
    invitedByUserId: inv.invitedByUserId,
    status: computeInvitationStatus(inv),
    expiresAt: inv.expiresAt.toISOString(),
    acceptedAt: inv.acceptedAt ? inv.acceptedAt.toISOString() : null,
    revokedAt: inv.revokedAt ? inv.revokedAt.toISOString() : null,
    createdAt: inv.createdAt.toISOString(),
  };
}

export function registerUserRoutes(
  app: FastifyInstance,
  stores: PlatformStores,
  resolveTenant: (req: never) => Promise<void>,
  env?: AppEnv,
  emailService?: EmailService,
) {
  app.get(
    "/users",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.USERS_READ)] },
    async (request, reply) => {
      const members = await stores.tenants.listTenantUsers(request.tenantCtx!.tenant.id);
      const views: TenantMemberView[] = members.map((m) => ({
        userId: m.userId,
        email: m.email,
        fullName: m.fullName,
        roles: m.roles,
        status: m.status,
        joinedAt: m.joinedAt.toISOString(),
      }));
      return reply.send(ok(views));
    },
  );

  app.get(
    "/users/invitations",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.USERS_INVITE)] },
    async (request, reply) => {
      const invitations = await stores.tenants.listInvitationsForTenant(request.tenantCtx!.tenant.id);
      return reply.send(ok(invitations.map(toInvitationView)));
    },
  );

  app.post(
    "/users/invitations",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.USERS_INVITE)] },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      requireTenantWritable(tenantCtx.tenant.status);

      const input = inviteUserSchema.parse(request.body);
      const isOwnerOrSuper =
        tenantCtx.roles.includes("INSTITUTION_OWNER") ||
        request.auth!.platformRoles.includes("SUPER_ADMIN");
      if (input.roles.includes("INSTITUTION_OWNER") && !isOwnerOrSuper) {
        throw new ForbiddenError("Only an institution owner can invite another owner");
      }

      const rawToken = generateOpaqueToken(24);
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

      const invitation = await stores.tenants.createInvitation({
        tenantId: tenantCtx.tenant.id,
        email: input.email,
        fullName: input.fullName ?? null,
        tokenHash: sha256(rawToken),
        roleCodes: input.roles,
        invitedByUserId: request.auth!.userId,
        expiresAt,
      });

      await stores.audit.append({
        tenantId: tenantCtx.tenant.id,
        actorUserId: request.auth!.userId,
        action: "users.invitation_created",
        resourceType: "staff_invitation",
        resourceId: invitation.id,
        metadata: { email: input.email, roles: input.roles },
        ipAddress: request.ip,
      });

      if (emailService && env) {
        await sendInvitationEmail(emailService, env, {
          to: input.email,
          tenantName: tenantCtx.tenant.name,
          roles: input.roles,
          token: rawToken,
        });
      }

      return reply.status(201).send(
        ok({
          invitationId: invitation.id,
          token: rawToken,
          expiresAt: invitation.expiresAt.toISOString(),
        }),
      );
    },
  );

  app.delete(
    "/users/invitations/:id",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.USERS_INVITE)] },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      requireTenantWritable(tenantCtx.tenant.status);

      const params = z.object({ id: z.string().uuid() }).parse(request.params);
      const existing = await stores.tenants.findInvitationByIdForTenant(tenantCtx.tenant.id, params.id);
      if (!existing) {
        throw new NotFoundError("Invitation not found");
      }
      if (existing.acceptedAt) {
        throw new ConflictError("Accepted invitations cannot be revoked");
      }
      if (existing.revokedAt) {
        return reply.send(ok(toInvitationView(existing)));
      }

      const revoked = await stores.tenants.markInvitationRevoked(tenantCtx.tenant.id, params.id);

      await stores.audit.append({
        tenantId: tenantCtx.tenant.id,
        actorUserId: request.auth!.userId,
        action: "users.invitation_revoked",
        resourceType: "staff_invitation",
        resourceId: revoked.id,
        metadata: { email: revoked.email },
        ipAddress: request.ip,
      });

      return reply.send(ok(toInvitationView(revoked)));
    },
  );

  app.post("/users/invitations/accept", async (request, reply) => {
    const auth = requireAuth(request);
    const input = acceptInvitationSchema.parse(request.body);

    const invitation = await stores.tenants.findInvitationByTokenHash(sha256(input.token));
    if (!invitation || invitation.acceptedAt || invitation.revokedAt) {
      throw new NotFoundError("Invitation not found or already used");
    }
    if (invitation.expiresAt.getTime() <= Date.now()) {
      throw new ValidationError("Invitation has expired");
    }
    if (invitation.email.toLowerCase() !== auth.email.toLowerCase()) {
      throw new ForbiddenError("Invitation was issued to a different email address");
    }

    const membership = await stores.tenants.addMember(
      invitation.tenantId,
      auth.userId,
      invitation.roleCodes,
      invitation.invitedByUserId,
    );
    await stores.tenants.markInvitationAccepted(invitation.id);

    await stores.audit.append({
      tenantId: invitation.tenantId,
      actorUserId: auth.userId,
      action: "users.invitation_accepted",
      resourceType: "tenant_membership",
      resourceId: membership.id,
      metadata: { roles: invitation.roleCodes },
      ipAddress: request.ip,
    });

    return reply.send(
      ok({
        tenantId: invitation.tenantId,
        membershipId: membership.id,
        roles: membership.roles,
      }),
    );
  });

  app.patch(
    "/users/:id/roles",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.USERS_ROLES_ASSIGN)] },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      requireTenantWritable(tenantCtx.tenant.status);

      const params = z.object({ id: z.string().uuid() }).parse(request.params);
      const input = updateMemberRolesSchema.parse(request.body);

      // Verify user belongs to THIS tenant before mutating roles
      const targetMembership = await stores.tenants.findMembership(tenantCtx.tenant.id, params.id);
      if (!targetMembership) {
        throw new NotFoundError("User is not a member of this tenant");
      }

      const actorIsOwnerOrSuper =
        tenantCtx.roles.includes("INSTITUTION_OWNER") ||
        request.auth!.platformRoles.includes("SUPER_ADMIN");
      const touchesOwnerRole =
        targetMembership.roles.includes("INSTITUTION_OWNER") !==
        input.roles.includes("INSTITUTION_OWNER");

      if (touchesOwnerRole && !actorIsOwnerOrSuper) {
        throw new ForbiddenError("Only an institution owner can grant or revoke the owner role");
      }

      // Prevent removing the last active INSTITUTION_OWNER
      if (
        targetMembership.roles.includes("INSTITUTION_OWNER") &&
        !input.roles.includes("INSTITUTION_OWNER")
      ) {
        const members = await stores.tenants.listTenantUsers(tenantCtx.tenant.id);
        const activeOwners = members.filter(
          (m) => m.status === "ACTIVE" && m.roles.includes("INSTITUTION_OWNER"),
        );
        if (activeOwners.length <= 1 && activeOwners[0]?.userId === params.id) {
          throw new ConflictError("Cannot remove the last active institution owner");
        }
      }

      await stores.tenants.setMemberRoles(
        tenantCtx.tenant.id,
        params.id,
        input.roles,
        request.auth!.userId,
      );

      await stores.audit.append({
        tenantId: tenantCtx.tenant.id,
        actorUserId: request.auth!.userId,
        action: "users.roles_updated",
        resourceType: "tenant_membership",
        resourceId: targetMembership.id,
        metadata: { targetUserId: params.id, newRoles: input.roles },
        ipAddress: request.ip,
      });

      return reply.send(ok({ updated: true, roles: input.roles }));
    },
  );

  app.patch(
    "/users/:id/status",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.USERS_ROLES_ASSIGN)] },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      requireTenantWritable(tenantCtx.tenant.status);

      const params = z.object({ id: z.string().uuid() }).parse(request.params);
      const input = updateMemberStatusSchema.parse(request.body);

      const targetMembership = await stores.tenants.findMembership(tenantCtx.tenant.id, params.id);
      if (!targetMembership) {
        throw new NotFoundError("User is not a member of this tenant");
      }

      if (input.status === "SUSPENDED") {
        const actorIsOwnerOrSuper =
          tenantCtx.roles.includes("INSTITUTION_OWNER") ||
          request.auth!.platformRoles.includes("SUPER_ADMIN");
        if (targetMembership.roles.includes("INSTITUTION_OWNER") && !actorIsOwnerOrSuper) {
          throw new ForbiddenError("Only an institution owner can suspend another owner");
        }
        if (targetMembership.roles.includes("INSTITUTION_OWNER")) {
          const members = await stores.tenants.listTenantUsers(tenantCtx.tenant.id);
          const activeOwners = members.filter(
            (m) => m.status === "ACTIVE" && m.roles.includes("INSTITUTION_OWNER"),
          );
          if (activeOwners.length <= 1 && activeOwners[0]?.userId === params.id) {
            throw new ConflictError("Cannot suspend the last active institution owner");
          }
        }
      }

      const updated = await stores.tenants.setMemberStatus(
        tenantCtx.tenant.id,
        params.id,
        input.status,
      );

      await stores.audit.append({
        tenantId: tenantCtx.tenant.id,
        actorUserId: request.auth!.userId,
        action: "users.membership_status_updated",
        resourceType: "tenant_membership",
        resourceId: updated.id,
        metadata: { targetUserId: params.id, status: input.status },
        ipAddress: request.ip,
      });

      return reply.send(ok({ userId: params.id, status: updated.status }));
    },
  );

  app.get(
    "/users/guardian-links",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.USERS_READ)] },
    async (request, reply) => {
      const links = await stores.tenants.listGuardianLinksForTenant(request.tenantCtx!.tenant.id);
      const views: GuardianLinkView[] = links.map((l) => ({
        id: l.id,
        guardianUserId: l.guardianUserId,
        guardianEmail: l.guardianEmail,
        guardianFullName: l.guardianFullName,
        childUserId: l.childUserId,
        childEmail: l.childEmail,
        childFullName: l.childFullName,
        relationship: l.relationship,
        status: l.status,
        createdAt: l.createdAt.toISOString(),
      }));
      return reply.send(ok(views));
    },
  );

  app.post(
    "/users/guardian-links",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.USERS_ROLES_ASSIGN)] },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      requireTenantWritable(tenantCtx.tenant.status);

      const body = adminCreateGuardianLinkSchema.parse(request.body);
      if (body.guardianUserId === body.childUserId) {
        throw new ValidationError("Guardian and child must be different users");
      }

      const guardianMember = await stores.tenants.findMembership(
        tenantCtx.tenant.id,
        body.guardianUserId,
      );
      const childMember = await stores.tenants.findMembership(
        tenantCtx.tenant.id,
        body.childUserId,
      );
      if (!guardianMember || !childMember) {
        throw new NotFoundError("Both guardian and child must belong to this tenant");
      }

      const link = await stores.tenants.createGuardianLink({
        tenantId: tenantCtx.tenant.id,
        guardianUserId: body.guardianUserId,
        childUserId: body.childUserId,
        relationship: body.relationship,
      });

      await stores.consents.record({
        tenantId: tenantCtx.tenant.id,
        subjectUserId: body.childUserId,
        guardianUserId: body.guardianUserId,
        consentType: "GUARDIAN_LINK_AND_OVERSIGHT",
        granted: body.consentGranted,
        ipAddress: request.ip,
      });

      await stores.audit.append({
        tenantId: tenantCtx.tenant.id,
        actorUserId: request.auth!.userId,
        action: "users.guardian_linked",
        resourceType: "guardian_link",
        resourceId: link.id,
        metadata: { guardianUserId: body.guardianUserId, childUserId: body.childUserId },
        ipAddress: request.ip,
      });

      return reply.status(201).send(ok(link));
    },
  );

  app.delete(
    "/users/guardian-links/:id",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.USERS_ROLES_ASSIGN)] },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      requireTenantWritable(tenantCtx.tenant.status);

      const params = z.object({ id: z.string().uuid() }).parse(request.params);
      const revoked = await stores.tenants.revokeGuardianLink(tenantCtx.tenant.id, params.id);

      await stores.audit.append({
        tenantId: tenantCtx.tenant.id,
        actorUserId: request.auth!.userId,
        action: "users.guardian_link_revoked",
        resourceType: "guardian_link",
        resourceId: revoked.id,
        metadata: {
          guardianUserId: revoked.guardianUserId,
          childUserId: revoked.childUserId,
        },
        ipAddress: request.ip,
      });

      return reply.send(ok({ id: revoked.id, status: revoked.status }));
    },
  );

  app.get(
    "/users/me/children",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.GUARDIAN_CHILD_VIEW)] },
    async (request, reply) => {
      const children = await stores.tenants.listLinkedChildren(
        request.tenantCtx!.tenant.id,
        request.auth!.userId,
      );
      return reply.send(ok(children));
    },
  );
}
