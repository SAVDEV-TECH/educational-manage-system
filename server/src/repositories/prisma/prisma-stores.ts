import { Prisma, PrismaClient } from "@prisma/client";
import type { CourseStatus, LessonProgressStatus, PlatformRole, TenantRole } from "@edu/types";
import { ConflictError, NotFoundError, ValidationError } from "../../core/errors.js";
import type {
  AssessmentAttemptRecord,
  AssessmentQuestionRecord,
  AssessmentRecord,
  CertificateRecord,
  CourseEnrolmentRecord,
  CourseLessonRecord,
  CourseListFilter,
  CourseModuleRecord,
  CourseRecord,
  EntitlementRecord,
  LearningPackageRecord,
  LessonAttachmentRecord,
  LessonProgressRecord,
  NotificationRecord,
  PackageSnapshot,
  PaymentRecord,
  PlatformStores,
  TenantRecord,
  UserRecord,
} from "../contracts.js";

/**
 * Executes a Prisma callback inside a transaction that sets PostgreSQL RLS session variables.
 * When `enableRls` is true, every tenant-scoped query has `app.current_tenant_id` enforced by Postgres.
 */
async function withTenantRls<T>(
  prisma: PrismaClient,
  tenantId: string,
  enableRls: boolean,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  if (!enableRls) {
    return fn(prisma);
  }
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.current_tenant_id', ${tenantId}, true)`;
    await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'off', true)`;
    return fn(tx);
  });
}

async function withBypassRls<T>(
  prisma: PrismaClient,
  enableRls: boolean,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  if (!enableRls) {
    return fn(prisma);
  }
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'on', true)`;
    return fn(tx);
  });
}

function mapUser(row: {
  id: string;
  email: string;
  passwordHash: string;
  status: "ACTIVE" | "SUSPENDED" | "DELETED";
  isMinor: boolean;
  dateOfBirth: Date | null;
  mfaEnabled: boolean;
  mfaSecretEncrypted: string | null;
  createdAt: Date;
  profile: { fullName: string; phone: string | null } | null;
  platformRoleAssignments: Array<{ role: { code: string } }>;
}): UserRecord {
  return {
    id: row.id,
    email: row.email,
    passwordHash: row.passwordHash,
    fullName: row.profile?.fullName ?? row.email,
    phone: row.profile?.phone ?? null,
    isMinor: row.isMinor,
    dateOfBirth: row.dateOfBirth ? row.dateOfBirth.toISOString().slice(0, 10) : null,
    mfaEnabled: row.mfaEnabled,
    mfaSecretEncrypted: row.mfaSecretEncrypted,
    status: row.status,
    platformRoles: row.platformRoleAssignments.map((a) => a.role.code as PlatformRole),
    createdAt: row.createdAt,
  };
}

function mapTenant(row: {
  id: string;
  name: string;
  slug: string;
  status: "ACTIVE" | "SOFT_FROZEN" | "SUSPENDED";
  currency: string;
  timezone: string;
  paystackSubaccountCode: string | null;
  createdAt: Date;
  settings: {
    supportEmail: string | null;
    requireOfflineMakerChecker: boolean;
    gracePeriodDays: number;
    allowMinorSelfSignup: boolean;
    logoUrl: string | null;
    primaryColor: string;
    accentColor: string;
    tagline: string | null;
  } | null;
}): TenantRecord {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    status: row.status,
    currency: "NGN",
    timezone: row.timezone,
    supportEmail: row.settings?.supportEmail ?? null,
    requireOfflineMakerChecker: row.settings?.requireOfflineMakerChecker ?? false,
    gracePeriodDays: row.settings?.gracePeriodDays ?? 7,
    allowMinorSelfSignup: row.settings?.allowMinorSelfSignup ?? false,
    paystackSubaccountCode: row.paystackSubaccountCode,
    logoUrl: row.settings?.logoUrl ?? null,
    primaryColor: row.settings?.primaryColor ?? "#0f172a",
    accentColor: row.settings?.accentColor ?? "#4f46e5",
    tagline: row.settings?.tagline ?? null,
    createdAt: row.createdAt,
  };
}

export function createPrismaStores(prisma: PrismaClient, enableRls = false): PlatformStores {
  return {
    users: {
      async findById(id) {
        const row = await prisma.user.findUnique({
          where: { id },
          include: {
            profile: true,
            platformRoleAssignments: { include: { role: true } },
          },
        });
        return row ? mapUser(row) : null;
      },
      async findByEmail(email) {
        const row = await prisma.user.findUnique({
          where: { email: email.toLowerCase() },
          include: {
            profile: true,
            platformRoleAssignments: { include: { role: true } },
          },
        });
        return row ? mapUser(row) : null;
      },
      async createUser(input) {
        try {
          const row = await prisma.user.create({
            data: {
              email: input.email.toLowerCase(),
              passwordHash: input.passwordHash,
              isMinor: input.isMinor,
              dateOfBirth: input.dateOfBirth ? new Date(input.dateOfBirth) : null,
              profile: {
                create: {
                  fullName: input.fullName,
                  phone: input.phone ?? null,
                },
              },
            },
            include: {
              profile: true,
              platformRoleAssignments: { include: { role: true } },
            },
          });
          return mapUser(row);
        } catch (err) {
          if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
            throw new ConflictError("Email address is already registered");
          }
          throw err;
        }
      },
      async updateMfa(userId, mfaEnabled, mfaSecretEncrypted) {
        await prisma.user.update({
          where: { id: userId },
          data: { mfaEnabled, mfaSecretEncrypted },
        });
      },
      async updatePasswordHash(userId, passwordHash) {
        await prisma.user.update({
          where: { id: userId },
          data: { passwordHash },
        });
      },
      async createSession(input) {
        return prisma.session.create({ data: input });
      },
      async findSessionByRefreshHash(hash) {
        return prisma.session.findUnique({ where: { refreshTokenHash: hash } });
      },
      async revokeSession(sessionId) {
        await prisma.session.updateMany({
          where: { id: sessionId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      },
      async revokeSessionFamily(familyId) {
        await prisma.session.updateMany({
          where: { familyId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      },
      async revokeAllSessionsForUser(userId) {
        await prisma.session.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      },
      async createPasswordResetToken(input) {
        return prisma.passwordResetToken.create({ data: input });
      },
      async consumePasswordResetToken(tokenHash, now = new Date()) {
        const existing = await prisma.passwordResetToken.findUnique({
          where: { tokenHash },
        });
        if (!existing || existing.usedAt || existing.expiresAt.getTime() <= now.getTime()) {
          return null;
        }
        const updated = await prisma.passwordResetToken.updateMany({
          where: { id: existing.id, usedAt: null },
          data: { usedAt: now },
        });
        if (updated.count === 0) return null;
        return { ...existing, usedAt: now };
      },
    },

    tenants: {
      async findById(tenantId) {
        const row = await prisma.tenant.findUnique({
          where: { id: tenantId },
          include: { settings: true },
        });
        return row ? mapTenant(row) : null;
      },
      async findBySlug(slug) {
        const row = await prisma.tenant.findUnique({
          where: { slug: slug.toLowerCase() },
          include: { settings: true },
        });
        return row ? mapTenant(row) : null;
      },
      async listMembershipsForUser(userId) {
        return withBypassRls(prisma, enableRls, async (tx) => {
          const rows = await tx.tenantMembership.findMany({
            where: { userId, status: "ACTIVE" },
            include: {
              tenant: { include: { settings: true } },
              roleAssignments: { include: { role: true } },
            },
          });
          return rows.map((r) => ({
            tenant: mapTenant(r.tenant),
            membership: {
              id: r.id,
              tenantId: r.tenantId,
              userId: r.userId,
              status: r.status,
              roles: r.roleAssignments.map((ra) => ra.role.code as TenantRole),
              joinedAt: r.joinedAt,
            },
          }));
        });
      },
      async findMembership(tenantId, userId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const row = await tx.tenantMembership.findUnique({
            where: { tenantId_userId: { tenantId, userId } },
            include: { roleAssignments: { include: { role: true } } },
          });
          if (!row) return null;
          return {
            id: row.id,
            tenantId: row.tenantId,
            userId: row.userId,
            status: row.status,
            roles: row.roleAssignments.map((ra) => ra.role.code as TenantRole),
            joinedAt: row.joinedAt,
          };
        });
      },
      async createTenantWithOwner(input) {
        return withBypassRls(prisma, enableRls, async (tx) => {
          const existing = await tx.tenant.findUnique({ where: { slug: input.slug.toLowerCase() } });
          if (existing) throw new ConflictError("Tenant slug already exists");

          const ownerRole = await tx.role.findUniqueOrThrow({
            where: { code: "INSTITUTION_OWNER" },
          });
          const plan = await tx.subscriptionPlan.findUniqueOrThrow({
            where: { code: input.planCode },
          });

          const now = new Date();
          const trialEnd = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);

          const tenant = await tx.tenant.create({
            data: {
              name: input.name,
              slug: input.slug.toLowerCase(),
              timezone: input.timezone,
              settings: { create: {} },
              subscriptions: {
                create: {
                  planId: plan.id,
                  status: "TRIAL",
                  currentPeriodStart: now,
                  currentPeriodEnd: trialEnd,
                },
              },
            },
            include: { settings: true },
          });

          const membership = await tx.tenantMembership.create({
            data: {
              tenantId: tenant.id,
              userId: input.ownerUserId,
              status: "ACTIVE",
            },
          });

          await tx.userRoleAssignment.create({
            data: {
              tenantId: tenant.id,
              membershipId: membership.id,
              roleId: ownerRole.id,
              grantedBy: input.ownerUserId,
            },
          });

          return mapTenant(tenant);
        });
      },
      async updateTenant(tenantId, patch) {
        const hasSettingsPatch =
          patch.supportEmail !== undefined ||
          patch.requireOfflineMakerChecker !== undefined ||
          patch.allowMinorSelfSignup !== undefined ||
          patch.gracePeriodDays !== undefined ||
          patch.logoUrl !== undefined ||
          patch.primaryColor !== undefined ||
          patch.accentColor !== undefined ||
          patch.tagline !== undefined;

        const updated = await prisma.tenant.update({
          where: { id: tenantId },
          data: {
            ...(patch.name !== undefined ? { name: patch.name } : {}),
            ...(patch.timezone !== undefined ? { timezone: patch.timezone } : {}),
            ...(patch.status !== undefined ? { status: patch.status } : {}),
            ...(patch.paystackSubaccountCode !== undefined
              ? { paystackSubaccountCode: patch.paystackSubaccountCode }
              : {}),
            ...(hasSettingsPatch
              ? {
                  settings: {
                    upsert: {
                      create: {
                        supportEmail: patch.supportEmail ?? null,
                        requireOfflineMakerChecker: patch.requireOfflineMakerChecker ?? false,
                        allowMinorSelfSignup: patch.allowMinorSelfSignup ?? false,
                        gracePeriodDays: patch.gracePeriodDays ?? 7,
                        logoUrl: patch.logoUrl ?? null,
                        primaryColor: patch.primaryColor ?? "#0f172a",
                        accentColor: patch.accentColor ?? "#4f46e5",
                        tagline: patch.tagline ?? null,
                      },
                      update: {
                        ...(patch.supportEmail !== undefined ? { supportEmail: patch.supportEmail } : {}),
                        ...(patch.requireOfflineMakerChecker !== undefined
                          ? { requireOfflineMakerChecker: patch.requireOfflineMakerChecker }
                          : {}),
                        ...(patch.allowMinorSelfSignup !== undefined
                          ? { allowMinorSelfSignup: patch.allowMinorSelfSignup }
                          : {}),
                        ...(patch.gracePeriodDays !== undefined
                          ? { gracePeriodDays: patch.gracePeriodDays }
                          : {}),
                        ...(patch.logoUrl !== undefined ? { logoUrl: patch.logoUrl } : {}),
                        ...(patch.primaryColor !== undefined ? { primaryColor: patch.primaryColor } : {}),
                        ...(patch.accentColor !== undefined ? { accentColor: patch.accentColor } : {}),
                        ...(patch.tagline !== undefined ? { tagline: patch.tagline } : {}),
                      },
                    },
                  },
                }
              : {}),
          },
          include: { settings: true },
        });
        return mapTenant(updated);
      },
      async listTenantUsers(tenantId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const rows = await tx.tenantMembership.findMany({
            where: { tenantId },
            include: {
              user: { include: { profile: true } },
              roleAssignments: { include: { role: true } },
            },
            orderBy: { joinedAt: "asc" },
          });
          return rows.map((r) => ({
            userId: r.userId,
            email: r.user.email,
            fullName: r.user.profile?.fullName ?? r.user.email,
            roles: r.roleAssignments.map((ra) => ra.role.code as TenantRole),
            status: r.status,
            joinedAt: r.joinedAt,
          }));
        });
      },
      async setMemberRoles(tenantId, userId, roles, grantedBy) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const membership = await tx.tenantMembership.findUnique({
            where: { tenantId_userId: { tenantId, userId } },
          });
          if (!membership) throw new NotFoundError("Tenant member not found");

          const roleRows = await tx.role.findMany({
            where: { code: { in: roles }, scope: "TENANT" },
          });

          await tx.userRoleAssignment.deleteMany({
            where: { tenantId, membershipId: membership.id },
          });

          await tx.userRoleAssignment.createMany({
            data: roleRows.map((r) => ({
              tenantId,
              membershipId: membership.id,
              roleId: r.id,
              grantedBy,
            })),
          });
        });
      },
      async setMemberStatus(tenantId, userId, status) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const membership = await tx.tenantMembership.findUnique({
            where: { tenantId_userId: { tenantId, userId } },
          });
          if (!membership) throw new NotFoundError("Tenant member not found");
          const updated = await tx.tenantMembership.update({
            where: { id: membership.id },
            data: { status },
            include: { roleAssignments: { include: { role: true } } },
          });
          return {
            id: updated.id,
            tenantId: updated.tenantId,
            userId: updated.userId,
            status: updated.status,
            roles: updated.roleAssignments.map((ra) => ra.role.code as TenantRole),
            joinedAt: updated.joinedAt,
          };
        });
      },
      async addMember(tenantId, userId, roles, grantedBy) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const membership = await tx.tenantMembership.upsert({
            where: { tenantId_userId: { tenantId, userId } },
            update: { status: "ACTIVE" },
            create: { tenantId, userId, status: "ACTIVE" },
          });

          const roleRows = await tx.role.findMany({
            where: { code: { in: roles }, scope: "TENANT" },
          });

          for (const r of roleRows) {
            await tx.userRoleAssignment.upsert({
              where: { membershipId_roleId: { membershipId: membership.id, roleId: r.id } },
              update: {},
              create: { tenantId, membershipId: membership.id, roleId: r.id, grantedBy },
            });
          }

          const finalRoles = await tx.userRoleAssignment.findMany({
            where: { tenantId, membershipId: membership.id },
            include: { role: true },
          });

          return {
            id: membership.id,
            tenantId: membership.tenantId,
            userId: membership.userId,
            status: membership.status,
            roles: finalRoles.map((ra) => ra.role.code as TenantRole),
            joinedAt: membership.joinedAt,
          };
        });
      },
      async createInvitation(input) {
        return withTenantRls(prisma, input.tenantId, enableRls, async (tx) => {
          const row = await tx.staffInvitation.create({
            data: {
              tenantId: input.tenantId,
              email: input.email.toLowerCase(),
              fullName: input.fullName,
              tokenHash: input.tokenHash,
              roleCodes: input.roleCodes,
              invitedByUserId: input.invitedByUserId,
              expiresAt: input.expiresAt,
            },
          });
          return {
            ...row,
            roleCodes: row.roleCodes as TenantRole[],
          };
        });
      },
      async listInvitationsForTenant(tenantId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const rows = await tx.staffInvitation.findMany({
            where: { tenantId },
            orderBy: { createdAt: "desc" },
          });
          return rows.map((row) => ({
            ...row,
            roleCodes: row.roleCodes as TenantRole[],
          }));
        });
      },
      async findInvitationByIdForTenant(tenantId, invitationId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const row = await tx.staffInvitation.findFirst({
            where: { id: invitationId, tenantId },
          });
          if (!row) return null;
          return { ...row, roleCodes: row.roleCodes as TenantRole[] };
        });
      },
      async findInvitationByTokenHash(tokenHash) {
        return withBypassRls(prisma, enableRls, async (tx) => {
          const row = await tx.staffInvitation.findUnique({ where: { tokenHash } });
          if (!row) return null;
          return { ...row, roleCodes: row.roleCodes as TenantRole[] };
        });
      },
      async markInvitationAccepted(invitationId) {
        await withBypassRls(prisma, enableRls, async (tx) => {
          await tx.staffInvitation.update({
            where: { id: invitationId },
            data: { acceptedAt: new Date() },
          });
        });
      },
      async markInvitationRevoked(tenantId, invitationId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const existing = await tx.staffInvitation.findFirst({
            where: { id: invitationId, tenantId },
          });
          if (!existing) throw new NotFoundError("Invitation not found");
          const updated = await tx.staffInvitation.update({
            where: { id: invitationId },
            data: { revokedAt: new Date() },
          });
          return { ...updated, roleCodes: updated.roleCodes as TenantRole[] };
        });
      },
      async createGuardianLink(input) {
        return withTenantRls(prisma, input.tenantId, enableRls, async (tx) => {
          return tx.guardianLink.upsert({
            where: {
              tenantId_guardianUserId_childUserId: {
                tenantId: input.tenantId,
                guardianUserId: input.guardianUserId,
                childUserId: input.childUserId,
              },
            },
            update: { status: "ACTIVE", relationship: input.relationship },
            create: {
              tenantId: input.tenantId,
              guardianUserId: input.guardianUserId,
              childUserId: input.childUserId,
              relationship: input.relationship,
            },
          });
        });
      },
      async listGuardianLinksForTenant(tenantId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const rows = await tx.guardianLink.findMany({
            where: { tenantId },
            include: {
              guardian: { include: { profile: true } },
              child: { include: { profile: true } },
            },
            orderBy: { createdAt: "desc" },
          });
          return rows.map((r) => ({
            id: r.id,
            guardianUserId: r.guardianUserId,
            guardianEmail: r.guardian.email,
            guardianFullName: r.guardian.profile?.fullName ?? r.guardian.email,
            childUserId: r.childUserId,
            childEmail: r.child.email,
            childFullName: r.child.profile?.fullName ?? r.child.email,
            relationship: r.relationship,
            status: r.status,
            createdAt: r.createdAt,
          }));
        });
      },
      async revokeGuardianLink(tenantId, linkId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const existing = await tx.guardianLink.findFirst({
            where: { id: linkId, tenantId },
          });
          if (!existing) throw new NotFoundError("Guardian link not found");
          return tx.guardianLink.update({
            where: { id: linkId },
            data: { status: "REVOKED" },
          });
        });
      },
      async listLinkedChildren(tenantId, guardianUserId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const rows = await tx.guardianLink.findMany({
            where: { tenantId, guardianUserId, status: "ACTIVE" },
            include: { child: { include: { profile: true } } },
          });
          return rows.map((r) => ({
            childUserId: r.childUserId,
            email: r.child.email,
            fullName: r.child.profile?.fullName ?? r.child.email,
            relationship: r.relationship,
          }));
        });
      },
      async getTenantStats(tenantId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const now = new Date();
          const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
          const [
            memberCount,
            activeMemberCount,
            suspendedMemberCount,
            pendingInvitationCount,
            courseCount,
            guardianLinkCount,
            recentAuditCount,
          ] = await Promise.all([
            tx.tenantMembership.count({ where: { tenantId } }),
            tx.tenantMembership.count({ where: { tenantId, status: "ACTIVE" } }),
            tx.tenantMembership.count({ where: { tenantId, status: "SUSPENDED" } }),
            tx.staffInvitation.count({
              where: { tenantId, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
            }),
            tx.course.count({ where: { tenantId } }),
            tx.guardianLink.count({ where: { tenantId, status: "ACTIVE" } }),
            tx.auditLog.count({ where: { tenantId, createdAt: { gte: sevenDaysAgo } } }),
          ]);
          return {
            memberCount,
            activeMemberCount,
            suspendedMemberCount,
            pendingInvitationCount,
            courseCount,
            guardianLinkCount,
            recentAuditCount,
          };
        });
      },
      async listAllTenants(filter) {
        return withBypassRls(prisma, enableRls, async (tx) => {
          const page = filter.page ?? 1;
          const pageSize = filter.pageSize ?? 25;
          const now = new Date();
          const where: Prisma.TenantWhereInput = {
            ...(filter.status ? { status: filter.status } : {}),
            ...(filter.search
              ? {
                  OR: [
                    { name: { contains: filter.search, mode: "insensitive" } },
                    { slug: { contains: filter.search, mode: "insensitive" } },
                  ],
                }
              : {}),
          };

          const [totalItems, rows] = await Promise.all([
            tx.tenant.count({ where }),
            tx.tenant.findMany({
              where,
              include: {
                settings: true,
                subscriptions: {
                  orderBy: { createdAt: "desc" },
                  take: 1,
                  include: { plan: true },
                },
                _count: {
                  select: {
                    memberships: true,
                    courses: true,
                    invitations: {
                      where: { acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
                    },
                  },
                },
              },
              orderBy: { createdAt: "desc" },
              skip: (page - 1) * pageSize,
              take: pageSize,
            }),
          ]);

          return {
            totalItems,
            items: rows.map((row) => ({
              tenant: mapTenant(row),
              planCode: row.subscriptions[0]?.plan.code ?? null,
              subscriptionStatus: row.subscriptions[0]?.status ?? null,
              memberCount: row._count.memberships,
              courseCount: row._count.courses,
              pendingInvitationCount: row._count.invitations,
            })),
          };
        });
      },
      async getTenantSummary(tenantId) {
        return withBypassRls(prisma, enableRls, async (tx) => {
          const now = new Date();
          const row = await tx.tenant.findUnique({
            where: { id: tenantId },
            include: {
              settings: true,
              subscriptions: {
                orderBy: { createdAt: "desc" },
                take: 1,
                include: { plan: true },
              },
              _count: {
                select: {
                  memberships: true,
                  courses: true,
                  invitations: {
                    where: { acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
                  },
                },
              },
            },
          });
          if (!row) return null;
          return {
            tenant: mapTenant(row),
            planCode: row.subscriptions[0]?.plan.code ?? null,
            subscriptionStatus: row.subscriptions[0]?.status ?? null,
            memberCount: row._count.memberships,
            courseCount: row._count.courses,
            pendingInvitationCount: row._count.invitations,
          };
        });
      },
      async getPlatformStats() {
        return withBypassRls(prisma, enableRls, async (tx) => {
          const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
          const [
            totalTenants,
            activeTenants,
            softFrozenTenants,
            suspendedTenants,
            totalUsers,
            totalCourses,
            recentAuditCount,
          ] = await Promise.all([
            tx.tenant.count(),
            tx.tenant.count({ where: { status: "ACTIVE" } }),
            tx.tenant.count({ where: { status: "SOFT_FROZEN" } }),
            tx.tenant.count({ where: { status: "SUSPENDED" } }),
            tx.user.count(),
            tx.course.count(),
            tx.auditLog.count({ where: { createdAt: { gte: sevenDaysAgo } } }),
          ]);
          return {
            totalTenants,
            activeTenants,
            softFrozenTenants,
            suspendedTenants,
            totalUsers,
            totalCourses,
            recentAuditCount,
          };
        });
      },
    },

    courses: {
      async listAllForTenant(tenantId, filter?: CourseListFilter) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const where: Prisma.CourseWhereInput = {
            tenantId,
            ...(filter?.status ? { status: filter.status } : {}),
            ...(filter?.category
              ? { category: { equals: filter.category, mode: "insensitive" } }
              : {}),
            ...(filter?.search
              ? {
                  OR: [
                    { title: { contains: filter.search, mode: "insensitive" } },
                    { slug: { contains: filter.search, mode: "insensitive" } },
                    { description: { contains: filter.search, mode: "insensitive" } },
                  ],
                }
              : {}),
          };
          const rows = await tx.course.findMany({
            where,
            include: { _count: { select: { modules: true, lessons: true } } },
            orderBy: { createdAt: "desc" },
          });
          return rows.map(({ _count, ...row }) => ({
            ...row,
            moduleCount: _count.modules,
            lessonCount: _count.lessons,
          })) as CourseRecord[];
        });
      },
      async listAssignedForUser(tenantId, userId, filter?: CourseListFilter) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const where: Prisma.CourseWhereInput = {
            tenantId,
            assignments: { some: { tenantId, userId } },
            ...(filter?.status ? { status: filter.status } : {}),
            ...(filter?.category
              ? { category: { equals: filter.category, mode: "insensitive" } }
              : {}),
            ...(filter?.search
              ? {
                  OR: [
                    { title: { contains: filter.search, mode: "insensitive" } },
                    { slug: { contains: filter.search, mode: "insensitive" } },
                    { description: { contains: filter.search, mode: "insensitive" } },
                  ],
                }
              : {}),
          };
          const rows = await tx.course.findMany({
            where,
            include: { _count: { select: { modules: true, lessons: true } } },
            orderBy: { createdAt: "desc" },
          });
          return rows.map(({ _count, ...row }) => ({
            ...row,
            moduleCount: _count.modules,
            lessonCount: _count.lessons,
          })) as CourseRecord[];
        });
      },
      async findByIdForTenant(tenantId, courseId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const row = await tx.course.findFirst({
            where: { id: courseId, tenantId },
            include: { _count: { select: { modules: true, lessons: true } } },
          });
          if (!row) return null;
          const { _count, ...rest } = row;
          return {
            ...rest,
            moduleCount: _count.modules,
            lessonCount: _count.lessons,
          } as CourseRecord;
        });
      },
      async createCourse(input) {
        return withTenantRls(prisma, input.tenantId, enableRls, async (tx) => {
          try {
            const row = await tx.course.create({
              data: {
                tenantId: input.tenantId,
                title: input.title,
                slug: input.slug,
                description: input.description,
                category: input.category ?? null,
                level: input.level ?? "ALL_LEVELS",
                thumbnailUrl: input.thumbnailUrl ?? null,
                estimatedDurationMinutes: input.estimatedDurationMinutes ?? null,
                createdByUserId: input.createdByUserId,
              },
            });
            return { ...row, moduleCount: 0, lessonCount: 0 } as CourseRecord;
          } catch (err) {
            if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
              throw new ConflictError("Course slug already exists in this institution");
            }
            throw err;
          }
        });
      },
      async updateCourse(tenantId, courseId, patch) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const existing = await tx.course.findFirst({ where: { id: courseId, tenantId } });
          if (!existing) throw new NotFoundError("Course not found");
          const row = await tx.course.update({
            where: { id: courseId },
            data: {
              ...(patch.title !== undefined ? { title: patch.title } : {}),
              ...(patch.description !== undefined ? { description: patch.description } : {}),
              ...(patch.category !== undefined ? { category: patch.category } : {}),
              ...(patch.level !== undefined ? { level: patch.level } : {}),
              ...(patch.thumbnailUrl !== undefined ? { thumbnailUrl: patch.thumbnailUrl } : {}),
              ...(patch.estimatedDurationMinutes !== undefined
                ? { estimatedDurationMinutes: patch.estimatedDurationMinutes }
                : {}),
              ...(patch.status !== undefined ? { status: patch.status } : {}),
              ...(patch.publishedAt !== undefined ? { publishedAt: patch.publishedAt } : {}),
              ...(patch.scheduledPublishAt !== undefined
                ? { scheduledPublishAt: patch.scheduledPublishAt }
                : {}),
            },
            include: { _count: { select: { modules: true, lessons: true } } },
          });
          const { _count, ...rest } = row;
          return {
            ...rest,
            moduleCount: _count.modules,
            lessonCount: _count.lessons,
          } as CourseRecord;
        });
      },
      async assignStaff(input) {
        return withTenantRls(prisma, input.tenantId, enableRls, async (tx) => {
          return tx.courseAssignment.upsert({
            where: {
              tenantId_courseId_userId: {
                tenantId: input.tenantId,
                courseId: input.courseId,
                userId: input.userId,
              },
            },
            update: { assignmentRole: input.assignmentRole, assignedByUserId: input.assignedByUserId },
            create: input,
          });
        });
      },
      async listAssignmentsForCourse(tenantId, courseId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const rows = await tx.courseAssignment.findMany({
            where: { tenantId, courseId },
            include: { user: { include: { profile: true } } },
            orderBy: { createdAt: "asc" },
          });
          return rows.map((r) => ({
            id: r.id,
            tenantId: r.tenantId,
            courseId: r.courseId,
            userId: r.userId,
            assignmentRole: r.assignmentRole,
            assignedByUserId: r.assignedByUserId,
            createdAt: r.createdAt,
            email: r.user.email,
            fullName: r.user.profile?.fullName ?? r.user.email,
          }));
        });
      },
      async removeStaffAssignment(tenantId, courseId, userId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const existing = await tx.courseAssignment.findUnique({
            where: { tenantId_courseId_userId: { tenantId, courseId, userId } },
          });
          if (!existing) throw new NotFoundError("Staff assignment not found");
          await tx.courseAssignment.delete({ where: { id: existing.id } });
        });
      },
      async isUserAssignedToCourse(tenantId, courseId, userId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const row = await tx.courseAssignment.findUnique({
            where: { tenantId_courseId_userId: { tenantId, courseId, userId } },
          });
          return Boolean(row);
        });
      },

      async listModulesForCourse(tenantId, courseId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const rows = await tx.courseModule.findMany({
            where: { tenantId, courseId },
            orderBy: [{ position: "asc" }, { createdAt: "asc" }],
          });
          return rows as CourseModuleRecord[];
        });
      },
      async findModuleByIdForCourse(tenantId, courseId, moduleId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const row = await tx.courseModule.findFirst({
            where: { id: moduleId, tenantId, courseId },
          });
          return row as CourseModuleRecord | null;
        });
      },
      async createModule(input) {
        return withTenantRls(prisma, input.tenantId, enableRls, async (tx) => {
          const agg = await tx.courseModule.aggregate({
            where: { tenantId: input.tenantId, courseId: input.courseId },
            _max: { position: true },
          });
          const position = (agg._max.position ?? -1) + 1;
          const row = await tx.courseModule.create({
            data: {
              tenantId: input.tenantId,
              courseId: input.courseId,
              title: input.title,
              description: input.description,
              isPublished: input.isPublished,
              position,
            },
          });
          return row as CourseModuleRecord;
        });
      },
      async updateModule(tenantId, courseId, moduleId, patch) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const existing = await tx.courseModule.findFirst({
            where: { id: moduleId, tenantId, courseId },
          });
          if (!existing) throw new NotFoundError("Course module not found");
          const row = await tx.courseModule.update({
            where: { id: moduleId },
            data: {
              ...(patch.title !== undefined ? { title: patch.title } : {}),
              ...(patch.description !== undefined ? { description: patch.description } : {}),
              ...(patch.isPublished !== undefined ? { isPublished: patch.isPublished } : {}),
            },
          });
          return row as CourseModuleRecord;
        });
      },
      async deleteModule(tenantId, courseId, moduleId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const existing = await tx.courseModule.findFirst({
            where: { id: moduleId, tenantId, courseId },
          });
          if (!existing) throw new NotFoundError("Course module not found");
          await tx.courseModule.delete({ where: { id: moduleId } });
        });
      },
      async reorderModules(tenantId, courseId, moduleIds) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const existing = await tx.courseModule.findMany({
            where: { tenantId, courseId },
            select: { id: true },
          });
          const existingSet = new Set(existing.map((m) => m.id));
          const uniqueIds = new Set(moduleIds);
          if (uniqueIds.size !== moduleIds.length || uniqueIds.size !== existingSet.size) {
            throw new ValidationError("moduleIds must contain every module in this course exactly once");
          }
          for (const id of moduleIds) {
            if (!existingSet.has(id)) {
              throw new ValidationError("All moduleIds must belong to this course");
            }
          }
          await Promise.all(
            moduleIds.map((id, position) =>
              tx.courseModule.update({ where: { id }, data: { position } }),
            ),
          );
          const rows = await tx.courseModule.findMany({
            where: { tenantId, courseId },
            orderBy: [{ position: "asc" }, { createdAt: "asc" }],
          });
          return rows as CourseModuleRecord[];
        });
      },

      async listLessonsForCourse(tenantId, courseId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const rows = await tx.courseLesson.findMany({
            where: { tenantId, courseId },
            orderBy: [{ position: "asc" }, { createdAt: "asc" }],
          });
          return rows as CourseLessonRecord[];
        });
      },
      async findLessonByIdForCourse(tenantId, courseId, lessonId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const row = await tx.courseLesson.findFirst({
            where: { id: lessonId, tenantId, courseId },
          });
          return row as CourseLessonRecord | null;
        });
      },
      async createLesson(input) {
        return withTenantRls(prisma, input.tenantId, enableRls, async (tx) => {
          const mod = await tx.courseModule.findFirst({
            where: { id: input.moduleId, tenantId: input.tenantId, courseId: input.courseId },
          });
          if (!mod) throw new NotFoundError("Course module not found");
          const agg = await tx.courseLesson.aggregate({
            where: { tenantId: input.tenantId, moduleId: input.moduleId },
            _max: { position: true },
          });
          const position = (agg._max.position ?? -1) + 1;
          const row = await tx.courseLesson.create({
            data: {
              tenantId: input.tenantId,
              courseId: input.courseId,
              moduleId: input.moduleId,
              title: input.title,
              contentType: input.contentType,
              summary: input.summary,
              bodyMarkdown: input.bodyMarkdown,
              durationMinutes: input.durationMinutes,
              isFreePreview: input.isFreePreview,
              position,
              videoProvider: input.videoProvider,
              streamVideoUid: input.streamVideoUid,
              videoPlaybackUrl: input.videoPlaybackUrl,
            },
          });
          return row as CourseLessonRecord;
        });
      },
      async updateLesson(tenantId, courseId, lessonId, patch) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const existing = await tx.courseLesson.findFirst({
            where: { id: lessonId, tenantId, courseId },
          });
          if (!existing) throw new NotFoundError("Course lesson not found");

          let nextPosition: number | undefined;
          if (patch.moduleId !== undefined && patch.moduleId !== existing.moduleId) {
            const targetMod = await tx.courseModule.findFirst({
              where: { id: patch.moduleId, tenantId, courseId },
            });
            if (!targetMod) throw new NotFoundError("Target module not found in this course");
            const agg = await tx.courseLesson.aggregate({
              where: { tenantId, moduleId: patch.moduleId },
              _max: { position: true },
            });
            nextPosition = (agg._max.position ?? -1) + 1;
          }

          const row = await tx.courseLesson.update({
            where: { id: lessonId },
            data: {
              ...(patch.moduleId !== undefined ? { moduleId: patch.moduleId } : {}),
              ...(nextPosition !== undefined ? { position: nextPosition } : {}),
              ...(patch.title !== undefined ? { title: patch.title } : {}),
              ...(patch.contentType !== undefined ? { contentType: patch.contentType } : {}),
              ...(patch.summary !== undefined ? { summary: patch.summary } : {}),
              ...(patch.bodyMarkdown !== undefined ? { bodyMarkdown: patch.bodyMarkdown } : {}),
              ...(patch.durationMinutes !== undefined ? { durationMinutes: patch.durationMinutes } : {}),
              ...(patch.isFreePreview !== undefined ? { isFreePreview: patch.isFreePreview } : {}),
              ...(patch.videoProvider !== undefined ? { videoProvider: patch.videoProvider } : {}),
              ...(patch.streamVideoUid !== undefined ? { streamVideoUid: patch.streamVideoUid } : {}),
              ...(patch.videoPlaybackUrl !== undefined ? { videoPlaybackUrl: patch.videoPlaybackUrl } : {}),
            },
          });
          return row as CourseLessonRecord;
        });
      },
      async deleteLesson(tenantId, courseId, lessonId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const existing = await tx.courseLesson.findFirst({
            where: { id: lessonId, tenantId, courseId },
          });
          if (!existing) throw new NotFoundError("Course lesson not found");
          await tx.courseLesson.delete({ where: { id: lessonId } });
        });
      },
      async reorderLessons(tenantId, courseId, moduleId, lessonIds) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const mod = await tx.courseModule.findFirst({
            where: { id: moduleId, tenantId, courseId },
          });
          if (!mod) throw new NotFoundError("Course module not found");
          const existing = await tx.courseLesson.findMany({
            where: { tenantId, courseId, moduleId },
            select: { id: true },
          });
          const existingSet = new Set(existing.map((l) => l.id));
          const uniqueIds = new Set(lessonIds);
          if (uniqueIds.size !== lessonIds.length || uniqueIds.size !== existingSet.size) {
            throw new ValidationError("lessonIds must contain every lesson in this module exactly once");
          }
          for (const id of lessonIds) {
            if (!existingSet.has(id)) {
              throw new ValidationError("All lessonIds must belong to this module");
            }
          }
          await Promise.all(
            lessonIds.map((id, position) =>
              tx.courseLesson.update({ where: { id }, data: { position } }),
            ),
          );
          const rows = await tx.courseLesson.findMany({
            where: { tenantId, courseId, moduleId },
            orderBy: [{ position: "asc" }, { createdAt: "asc" }],
          });
          return rows as CourseLessonRecord[];
        });
      },

      async listAttachmentsForCourse(tenantId, courseId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const rows = await tx.lessonAttachment.findMany({
            where: { tenantId, courseId },
            orderBy: { createdAt: "asc" },
          });
          return rows as LessonAttachmentRecord[];
        });
      },
      async createAttachment(input) {
        return withTenantRls(prisma, input.tenantId, enableRls, async (tx) => {
          const lesson = await tx.courseLesson.findFirst({
            where: { id: input.lessonId, tenantId: input.tenantId, courseId: input.courseId },
          });
          if (!lesson) throw new NotFoundError("Course lesson not found");
          const row = await tx.lessonAttachment.create({ data: input });
          return row as LessonAttachmentRecord;
        });
      },
      async deleteAttachment(tenantId, courseId, lessonId, attachmentId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const existing = await tx.lessonAttachment.findFirst({
            where: { id: attachmentId, tenantId, courseId, lessonId },
          });
          if (!existing) throw new NotFoundError("Lesson attachment not found");
          await tx.lessonAttachment.delete({ where: { id: attachmentId } });
        });
      },
    },

    commercial: {
      async listPackagesForTenant(tenantId, options) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const rows = await tx.learningPackage.findMany({
            where: { tenantId, ...(options?.activeOnly ? { isActive: true } : {}) },
            include: { courses: { include: { course: true } } },
            orderBy: { createdAt: "desc" },
          });
          return rows.map((row) => ({
            id: row.id,
            tenantId: row.tenantId,
            name: row.name,
            slug: row.slug,
            description: row.description,
            priceKobo: row.priceKobo,
            currency: "NGN" as const,
            accessMode: row.accessMode,
            durationDays: row.durationDays,
            cohortStartAt: row.cohortStartAt,
            cohortEndAt: row.cohortEndAt,
            isActive: row.isActive,
            courseIds: row.courses.map((pc) => pc.courseId),
            courses: row.courses.map((pc) => ({
              id: pc.course.id,
              title: pc.course.title,
              slug: pc.course.slug,
              status: pc.course.status as CourseStatus,
            })),
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
          }));
        });
      },
      async findPackageByIdForTenant(tenantId, packageId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const row = await tx.learningPackage.findFirst({
            where: { id: packageId, tenantId },
            include: { courses: { include: { course: true } } },
          });
          if (!row) return null;
          return {
            id: row.id,
            tenantId: row.tenantId,
            name: row.name,
            slug: row.slug,
            description: row.description,
            priceKobo: row.priceKobo,
            currency: "NGN" as const,
            accessMode: row.accessMode,
            durationDays: row.durationDays,
            cohortStartAt: row.cohortStartAt,
            cohortEndAt: row.cohortEndAt,
            isActive: row.isActive,
            courseIds: row.courses.map((pc) => pc.courseId),
            courses: row.courses.map((pc) => ({
              id: pc.course.id,
              title: pc.course.title,
              slug: pc.course.slug,
              status: pc.course.status as CourseStatus,
            })),
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
          };
        });
      },
      async createPackage(input) {
        return withTenantRls(prisma, input.tenantId, enableRls, async (tx) => {
          const uniqueCourseIds = [...new Set(input.courseIds)];
          const validCount = await tx.course.count({
            where: { tenantId: input.tenantId, id: { in: uniqueCourseIds } },
          });
          if (validCount !== uniqueCourseIds.length) {
            throw new ValidationError("All courseIds must belong to this tenant");
          }
          try {
            const row = await tx.learningPackage.create({
              data: {
                tenantId: input.tenantId,
                name: input.name,
                slug: input.slug.toLowerCase(),
                description: input.description,
                priceKobo: input.priceKobo,
                currency: "NGN",
                accessMode: input.accessMode,
                durationDays: input.durationDays,
                cohortStartAt: input.cohortStartAt,
                cohortEndAt: input.cohortEndAt,
                isActive: input.isActive,
                courses: {
                  create: uniqueCourseIds.map((courseId) => ({
                    tenantId: input.tenantId,
                    courseId,
                  })),
                },
              },
              include: { courses: { include: { course: true } } },
            });
            return {
              id: row.id,
              tenantId: row.tenantId,
              name: row.name,
              slug: row.slug,
              description: row.description,
              priceKobo: row.priceKobo,
              currency: "NGN" as const,
              accessMode: row.accessMode,
              durationDays: row.durationDays,
              cohortStartAt: row.cohortStartAt,
              cohortEndAt: row.cohortEndAt,
              isActive: row.isActive,
              courseIds: row.courses.map((pc) => pc.courseId),
              courses: row.courses.map((pc) => ({
                id: pc.course.id,
                title: pc.course.title,
                slug: pc.course.slug,
                status: pc.course.status as CourseStatus,
              })),
              createdAt: row.createdAt,
              updatedAt: row.updatedAt,
            } satisfies LearningPackageRecord;
          } catch (err) {
            if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
              throw new ConflictError("Package slug already exists in this institution");
            }
            throw err;
          }
        });
      },
      async updatePackage(tenantId, packageId, patch) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const existing = await tx.learningPackage.findFirst({
            where: { id: packageId, tenantId },
          });
          if (!existing) throw new NotFoundError("Learning package not found");

          if (patch.courseIds !== undefined) {
            const uniqueCourseIds = [...new Set(patch.courseIds)];
            const validCount = await tx.course.count({
              where: { tenantId, id: { in: uniqueCourseIds } },
            });
            if (validCount !== uniqueCourseIds.length) {
              throw new ValidationError("All courseIds must belong to this tenant");
            }
            await tx.packageCourse.deleteMany({ where: { tenantId, packageId } });
            await tx.packageCourse.createMany({
              data: uniqueCourseIds.map((courseId) => ({ tenantId, packageId, courseId })),
            });
          }

          const row = await tx.learningPackage.update({
            where: { id: packageId },
            data: {
              ...(patch.name !== undefined ? { name: patch.name } : {}),
              ...(patch.description !== undefined ? { description: patch.description } : {}),
              ...(patch.priceKobo !== undefined ? { priceKobo: patch.priceKobo } : {}),
              ...(patch.accessMode !== undefined ? { accessMode: patch.accessMode } : {}),
              ...(patch.durationDays !== undefined ? { durationDays: patch.durationDays } : {}),
              ...(patch.cohortStartAt !== undefined ? { cohortStartAt: patch.cohortStartAt } : {}),
              ...(patch.cohortEndAt !== undefined ? { cohortEndAt: patch.cohortEndAt } : {}),
              ...(patch.isActive !== undefined ? { isActive: patch.isActive } : {}),
            },
            include: { courses: { include: { course: true } } },
          });

          return {
            id: row.id,
            tenantId: row.tenantId,
            name: row.name,
            slug: row.slug,
            description: row.description,
            priceKobo: row.priceKobo,
            currency: "NGN" as const,
            accessMode: row.accessMode,
            durationDays: row.durationDays,
            cohortStartAt: row.cohortStartAt,
            cohortEndAt: row.cohortEndAt,
            isActive: row.isActive,
            courseIds: row.courses.map((pc) => pc.courseId),
            courses: row.courses.map((pc) => ({
              id: pc.course.id,
              title: pc.course.title,
              slug: pc.course.slug,
              status: pc.course.status as CourseStatus,
            })),
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
          };
        });
      },

      async createPayment(input) {
        return withTenantRls(prisma, input.tenantId, enableRls, async (tx) => {
          try {
            const row = await tx.payment.create({
              data: {
                tenantId: input.tenantId,
                packageId: input.packageId,
                studentUserId: input.studentUserId,
                submittedByUserId: input.submittedByUserId,
                method: input.method,
                status: "PENDING",
                amountKobo: input.amountKobo,
                platformFeeKobo: input.platformFeeKobo,
                institutionNetKobo: input.institutionNetKobo,
                currency: "NGN",
                reference: input.reference,
                externalReference: input.externalReference,
                paystackSubaccountCode: input.paystackSubaccountCode,
                receiptStorageKey: input.receiptStorageKey,
                notes: input.notes,
                packageSnapshotJson: input.packageSnapshot as unknown as Prisma.InputJsonValue,
              },
              include: {
                package: true,
                student: { include: { profile: true } },
              },
            });
            return {
              id: row.id,
              tenantId: row.tenantId,
              packageId: row.packageId,
              packageName: row.package.name,
              studentUserId: row.studentUserId,
              studentEmail: row.student.email,
              studentFullName: row.student.profile?.fullName ?? row.student.email,
              submittedByUserId: row.submittedByUserId,
              method: row.method,
              status: row.status,
              amountKobo: row.amountKobo,
              platformFeeKobo: row.platformFeeKobo,
              institutionNetKobo: row.institutionNetKobo,
              currency: "NGN" as const,
              reference: row.reference,
              externalReference: row.externalReference,
              paystackSubaccountCode: row.paystackSubaccountCode,
              receiptStorageKey: row.receiptStorageKey,
              notes: row.notes,
              makerUserId: row.makerUserId,
              makerVerifiedAt: row.makerVerifiedAt,
              approvedByUserId: row.approvedByUserId,
              approvedAt: row.approvedAt,
              rejectedReason: row.rejectedReason,
              refundedAt: row.refundedAt,
              refundReason: row.refundReason,
              packageSnapshot: row.packageSnapshotJson as unknown as PackageSnapshot,
              createdAt: row.createdAt,
              updatedAt: row.updatedAt,
            } satisfies PaymentRecord;
          } catch (err) {
            if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
              throw new ConflictError("Payment reference already exists");
            }
            throw err;
          }
        });
      },
      async findPaymentByIdForTenant(tenantId, paymentId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const row = await tx.payment.findFirst({
            where: { id: paymentId, tenantId },
            include: { package: true, student: { include: { profile: true } } },
          });
          if (!row) return null;
          return {
            id: row.id,
            tenantId: row.tenantId,
            packageId: row.packageId,
            packageName: row.package.name,
            studentUserId: row.studentUserId,
            studentEmail: row.student.email,
            studentFullName: row.student.profile?.fullName ?? row.student.email,
            submittedByUserId: row.submittedByUserId,
            method: row.method,
            status: row.status,
            amountKobo: row.amountKobo,
            platformFeeKobo: row.platformFeeKobo,
            institutionNetKobo: row.institutionNetKobo,
            currency: "NGN" as const,
            reference: row.reference,
            externalReference: row.externalReference,
            paystackSubaccountCode: row.paystackSubaccountCode,
            receiptStorageKey: row.receiptStorageKey,
            notes: row.notes,
            makerUserId: row.makerUserId,
            makerVerifiedAt: row.makerVerifiedAt,
            approvedByUserId: row.approvedByUserId,
            approvedAt: row.approvedAt,
            rejectedReason: row.rejectedReason,
            refundedAt: row.refundedAt,
            refundReason: row.refundReason,
            packageSnapshot: row.packageSnapshotJson as unknown as PackageSnapshot,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
          };
        });
      },
      async findPaymentByReference(reference) {
        return withBypassRls(prisma, enableRls, async (tx) => {
          const row = await tx.payment.findUnique({
            where: { reference },
            include: { package: true, student: { include: { profile: true } } },
          });
          if (!row) return null;
          return {
            id: row.id,
            tenantId: row.tenantId,
            packageId: row.packageId,
            packageName: row.package.name,
            studentUserId: row.studentUserId,
            studentEmail: row.student.email,
            studentFullName: row.student.profile?.fullName ?? row.student.email,
            submittedByUserId: row.submittedByUserId,
            method: row.method,
            status: row.status,
            amountKobo: row.amountKobo,
            platformFeeKobo: row.platformFeeKobo,
            institutionNetKobo: row.institutionNetKobo,
            currency: "NGN" as const,
            reference: row.reference,
            externalReference: row.externalReference,
            paystackSubaccountCode: row.paystackSubaccountCode,
            receiptStorageKey: row.receiptStorageKey,
            notes: row.notes,
            makerUserId: row.makerUserId,
            makerVerifiedAt: row.makerVerifiedAt,
            approvedByUserId: row.approvedByUserId,
            approvedAt: row.approvedAt,
            rejectedReason: row.rejectedReason,
            refundedAt: row.refundedAt,
            refundReason: row.refundReason,
            packageSnapshot: row.packageSnapshotJson as unknown as PackageSnapshot,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
          };
        });
      },
      async listPaymentsForTenant(tenantId, filter) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const rows = await tx.payment.findMany({
            where: {
              tenantId,
              ...(filter?.status ? { status: filter.status } : {}),
              ...(filter?.method ? { method: filter.method } : {}),
              ...(filter?.studentUserId ? { studentUserId: filter.studentUserId } : {}),
            },
            include: { package: true, student: { include: { profile: true } } },
            orderBy: { createdAt: "desc" },
          });
          return rows.map((row) => ({
            id: row.id,
            tenantId: row.tenantId,
            packageId: row.packageId,
            packageName: row.package.name,
            studentUserId: row.studentUserId,
            studentEmail: row.student.email,
            studentFullName: row.student.profile?.fullName ?? row.student.email,
            submittedByUserId: row.submittedByUserId,
            method: row.method,
            status: row.status,
            amountKobo: row.amountKobo,
            platformFeeKobo: row.platformFeeKobo,
            institutionNetKobo: row.institutionNetKobo,
            currency: "NGN" as const,
            reference: row.reference,
            externalReference: row.externalReference,
            paystackSubaccountCode: row.paystackSubaccountCode,
            receiptStorageKey: row.receiptStorageKey,
            notes: row.notes,
            makerUserId: row.makerUserId,
            makerVerifiedAt: row.makerVerifiedAt,
            approvedByUserId: row.approvedByUserId,
            approvedAt: row.approvedAt,
            rejectedReason: row.rejectedReason,
            refundedAt: row.refundedAt,
            refundReason: row.refundReason,
            packageSnapshot: row.packageSnapshotJson as unknown as PackageSnapshot,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
          }));
        });
      },
      async updatePayment(tenantId, paymentId, patch) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const existing = await tx.payment.findFirst({ where: { id: paymentId, tenantId } });
          if (!existing) throw new NotFoundError("Payment not found");
          const row = await tx.payment.update({
            where: { id: paymentId },
            data: {
              ...(patch.status !== undefined ? { status: patch.status } : {}),
              ...(patch.makerUserId !== undefined ? { makerUserId: patch.makerUserId } : {}),
              ...(patch.makerVerifiedAt !== undefined ? { makerVerifiedAt: patch.makerVerifiedAt } : {}),
              ...(patch.approvedByUserId !== undefined ? { approvedByUserId: patch.approvedByUserId } : {}),
              ...(patch.approvedAt !== undefined ? { approvedAt: patch.approvedAt } : {}),
              ...(patch.rejectedReason !== undefined ? { rejectedReason: patch.rejectedReason } : {}),
              ...(patch.refundedAt !== undefined ? { refundedAt: patch.refundedAt } : {}),
              ...(patch.refundReason !== undefined ? { refundReason: patch.refundReason } : {}),
              ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
            },
            include: { package: true, student: { include: { profile: true } } },
          });
          return {
            id: row.id,
            tenantId: row.tenantId,
            packageId: row.packageId,
            packageName: row.package.name,
            studentUserId: row.studentUserId,
            studentEmail: row.student.email,
            studentFullName: row.student.profile?.fullName ?? row.student.email,
            submittedByUserId: row.submittedByUserId,
            method: row.method,
            status: row.status,
            amountKobo: row.amountKobo,
            platformFeeKobo: row.platformFeeKobo,
            institutionNetKobo: row.institutionNetKobo,
            currency: "NGN" as const,
            reference: row.reference,
            externalReference: row.externalReference,
            paystackSubaccountCode: row.paystackSubaccountCode,
            receiptStorageKey: row.receiptStorageKey,
            notes: row.notes,
            makerUserId: row.makerUserId,
            makerVerifiedAt: row.makerVerifiedAt,
            approvedByUserId: row.approvedByUserId,
            approvedAt: row.approvedAt,
            rejectedReason: row.rejectedReason,
            refundedAt: row.refundedAt,
            refundReason: row.refundReason,
            packageSnapshot: row.packageSnapshotJson as unknown as PackageSnapshot,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
          };
        });
      },

      async grantOrExtendEntitlement(input) {
        return withTenantRls(prisma, input.tenantId, enableRls, async (tx) => {
          const now = input.now ?? new Date();
          const existing = await tx.entitlement.findUnique({
            where: {
              tenantId_userId_packageId: {
                tenantId: input.tenantId,
                userId: input.userId,
                packageId: input.packageId,
              },
            },
          });

          const isCurrentlyActive =
            existing !== null &&
            existing.status === "ACTIVE" &&
            existing.expiresAt.getTime() > now.getTime();

          let startsAt = now;
          let expiresAt: Date;
          if (input.accessMode === "ROLLING_DAYS") {
            const days = input.durationDays ?? 30;
            const baseMs = isCurrentlyActive ? existing.expiresAt.getTime() : now.getTime();
            startsAt = isCurrentlyActive ? existing.startsAt : now;
            expiresAt = new Date(baseMs + days * 24 * 60 * 60 * 1000);
          } else {
            const cohortStart = input.cohortStartAt ?? now;
            const cohortEnd = input.cohortEndAt ?? new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
            startsAt = cohortStart;
            const existingEnd = isCurrentlyActive ? existing.expiresAt.getTime() : 0;
            expiresAt = new Date(Math.max(cohortEnd.getTime(), existingEnd));
          }

          const entRow = await tx.entitlement.upsert({
            where: {
              tenantId_userId_packageId: {
                tenantId: input.tenantId,
                userId: input.userId,
                packageId: input.packageId,
              },
            },
            update: {
              status: "ACTIVE",
              startsAt,
              expiresAt,
              lastPaymentId: input.paymentId,
              revokedAt: null,
              revokedReason: null,
            },
            create: {
              tenantId: input.tenantId,
              userId: input.userId,
              packageId: input.packageId,
              status: "ACTIVE",
              startsAt,
              expiresAt,
              lastPaymentId: input.paymentId,
            },
            include: {
              user: { include: { profile: true } },
              package: { include: { courses: true } },
            },
          });

          const enrolmentsOut: CourseEnrolmentRecord[] = [];
          for (const courseId of new Set(input.courseIds)) {
            const enr = await tx.courseEnrolment.upsert({
              where: {
                tenantId_userId_courseId_entitlementId: {
                  tenantId: input.tenantId,
                  userId: input.userId,
                  courseId,
                  entitlementId: entRow.id,
                },
              },
              update: { status: "ACTIVE", expiresAt, revokedAt: null },
              create: {
                tenantId: input.tenantId,
                userId: input.userId,
                courseId,
                entitlementId: entRow.id,
                status: "ACTIVE",
                enrolledAt: now,
                expiresAt,
              },
              include: { course: true },
            });
            enrolmentsOut.push({
              id: enr.id,
              tenantId: enr.tenantId,
              userId: enr.userId,
              courseId: enr.courseId,
              courseTitle: enr.course.title,
              courseSlug: enr.course.slug,
              entitlementId: enr.entitlementId,
              status: enr.status,
              enrolledAt: enr.enrolledAt,
              expiresAt: enr.expiresAt,
              revokedAt: enr.revokedAt,
            });
          }

          const entitlement: EntitlementRecord = {
            id: entRow.id,
            tenantId: entRow.tenantId,
            userId: entRow.userId,
            userEmail: entRow.user.email,
            userFullName: entRow.user.profile?.fullName ?? entRow.user.email,
            packageId: entRow.packageId,
            packageName: entRow.package.name,
            status: entRow.status,
            startsAt: entRow.startsAt,
            expiresAt: entRow.expiresAt,
            lastPaymentId: entRow.lastPaymentId,
            revokedAt: entRow.revokedAt,
            revokedReason: entRow.revokedReason,
            courseIds: entRow.package.courses.map((c) => c.courseId),
            createdAt: entRow.createdAt,
            updatedAt: entRow.updatedAt,
          };

          return { entitlement, enrolments: enrolmentsOut };
        });
      },

      async revokeEntitlementByPayment(tenantId, paymentId, reason, now = new Date()) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const payment = await tx.payment.findFirst({ where: { id: paymentId, tenantId } });
          if (!payment) {
            return { entitlement: null, revokedEnrolmentCount: 0, revokedCertificateCount: 0 };
          }

          const ent = await tx.entitlement.findUnique({
            where: {
              tenantId_userId_packageId: {
                tenantId,
                userId: payment.studentUserId,
                packageId: payment.packageId,
              },
            },
          });
          if (!ent) {
            return { entitlement: null, revokedEnrolmentCount: 0, revokedCertificateCount: 0 };
          }

          const updatedEnt = await tx.entitlement.update({
            where: { id: ent.id },
            data: { status: "REVOKED", revokedAt: now, revokedReason: reason },
            include: {
              user: { include: { profile: true } },
              package: { include: { courses: true } },
            },
          });

          const courseIds = updatedEnt.package.courses.map((c) => c.courseId);

          const revokedEnrs = await tx.courseEnrolment.updateMany({
            where: { tenantId, entitlementId: ent.id, status: { not: "REVOKED" } },
            data: { status: "REVOKED", revokedAt: now },
          });

          const revokedCerts = await tx.certificate.updateMany({
            where: {
              tenantId,
              userId: payment.studentUserId,
              status: "ISSUED",
              OR: [{ entitlementId: ent.id }, { courseId: { in: courseIds } }],
            },
            data: { status: "REVOKED", revokedAt: now, revokedReason: reason },
          });

          return {
            entitlement: {
              id: updatedEnt.id,
              tenantId: updatedEnt.tenantId,
              userId: updatedEnt.userId,
              userEmail: updatedEnt.user.email,
              userFullName: updatedEnt.user.profile?.fullName ?? updatedEnt.user.email,
              packageId: updatedEnt.packageId,
              packageName: updatedEnt.package.name,
              status: updatedEnt.status,
              startsAt: updatedEnt.startsAt,
              expiresAt: updatedEnt.expiresAt,
              lastPaymentId: updatedEnt.lastPaymentId,
              revokedAt: updatedEnt.revokedAt,
              revokedReason: updatedEnt.revokedReason,
              courseIds,
              createdAt: updatedEnt.createdAt,
              updatedAt: updatedEnt.updatedAt,
            },
            revokedEnrolmentCount: revokedEnrs.count,
            revokedCertificateCount: revokedCerts.count,
          };
        });
      },

      async listEntitlementsForTenant(tenantId, filter) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const rows = await tx.entitlement.findMany({
            where: {
              tenantId,
              ...(filter?.status ? { status: filter.status } : {}),
              ...(filter?.userId ? { userId: filter.userId } : {}),
            },
            include: {
              user: { include: { profile: true } },
              package: { include: { courses: true } },
            },
            orderBy: { updatedAt: "desc" },
          });
          return rows.map((row) => ({
            id: row.id,
            tenantId: row.tenantId,
            userId: row.userId,
            userEmail: row.user.email,
            userFullName: row.user.profile?.fullName ?? row.user.email,
            packageId: row.packageId,
            packageName: row.package.name,
            status: row.status,
            startsAt: row.startsAt,
            expiresAt: row.expiresAt,
            lastPaymentId: row.lastPaymentId,
            revokedAt: row.revokedAt,
            revokedReason: row.revokedReason,
            courseIds: row.package.courses.map((c) => c.courseId),
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
          }));
        });
      },

      async listEnrolmentsForUser(tenantId, userId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const rows = await tx.courseEnrolment.findMany({
            where: { tenantId, userId },
            include: { course: true },
            orderBy: { enrolledAt: "desc" },
          });
          return rows.map((enr) => ({
            id: enr.id,
            tenantId: enr.tenantId,
            userId: enr.userId,
            courseId: enr.courseId,
            courseTitle: enr.course.title,
            courseSlug: enr.course.slug,
            entitlementId: enr.entitlementId,
            status: enr.status,
            enrolledAt: enr.enrolledAt,
            expiresAt: enr.expiresAt,
            revokedAt: enr.revokedAt,
          }));
        });
      },
      async listEnrolmentsForTenant(tenantId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const rows = await tx.courseEnrolment.findMany({
            where: { tenantId },
            include: { course: true },
            orderBy: { enrolledAt: "desc" },
          });
          return rows.map((enr) => ({
            id: enr.id,
            tenantId: enr.tenantId,
            userId: enr.userId,
            courseId: enr.courseId,
            courseTitle: enr.course.title,
            courseSlug: enr.course.slug,
            entitlementId: enr.entitlementId,
            status: enr.status,
            enrolledAt: enr.enrolledAt,
            expiresAt: enr.expiresAt,
            revokedAt: enr.revokedAt,
          }));
        });
      },

      async sweepExpiredEntitlements(options) {
        const now = options?.now ?? new Date();
        const runSweep = async (tx: Prisma.TransactionClient) => {
          const entWhere: Prisma.EntitlementWhereInput = {
            ...(options?.tenantId ? { tenantId: options.tenantId } : {}),
            status: "ACTIVE",
            expiresAt: { lte: now },
          };
          const enrWhere: Prisma.CourseEnrolmentWhereInput = {
            ...(options?.tenantId ? { tenantId: options.tenantId } : {}),
            status: "ACTIVE",
            expiresAt: { lte: now },
          };
          const [entRes, enrRes] = await Promise.all([
            tx.entitlement.updateMany({ where: entWhere, data: { status: "EXPIRED" } }),
            tx.courseEnrolment.updateMany({ where: enrWhere, data: { status: "EXPIRED" } }),
          ]);
          return {
            expiredEntitlementCount: entRes.count,
            expiredEnrolmentCount: enrRes.count,
          };
        };
        if (options?.tenantId) {
          return withTenantRls(prisma, options.tenantId, enableRls, runSweep);
        }
        return withBypassRls(prisma, enableRls, runSweep);
      },

      async recordWebhookEventOnce(provider, eventKey, eventType, payloadJson) {
        try {
          await prisma.webhookEvent.create({
            data: {
              provider,
              eventKey: `${provider}:${eventKey}`,
              eventType,
              payloadJson: payloadJson as Prisma.InputJsonValue,
            },
          });
          return true;
        } catch (err) {
          if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
            return false;
          }
          throw err;
        }
      },
    },

    learning: {
      async upsertLessonProgress(input) {
        return withTenantRls(prisma, input.tenantId, enableRls, async (tx) => {
          const now = input.now ?? new Date();
          const existing = await tx.lessonProgress.findUnique({
            where: {
              tenantId_userId_lessonId: {
                tenantId: input.tenantId,
                userId: input.userId,
                lessonId: input.lessonId,
              },
            },
          });

          const explicitStatus: LessonProgressStatus | undefined =
            input.completed === true
              ? "COMPLETED"
              : input.completed === false
                ? "IN_PROGRESS"
                : input.status;

          const nextWatched = Math.max(existing?.watchedSeconds ?? 0, input.watchedSeconds ?? 0);
          const nextPosition =
            input.lastPositionSeconds !== undefined
              ? input.lastPositionSeconds
              : (existing?.lastPositionSeconds ?? 0);
          const nextPercent =
            explicitStatus === "COMPLETED"
              ? 100
              : input.completionPercent !== undefined
                ? input.completionPercent
                : (existing?.completionPercent ?? 0);

          const finalStatus: LessonProgressStatus =
            explicitStatus ??
            (nextPercent >= 100
              ? "COMPLETED"
              : nextPercent > 0 || nextWatched > 0
                ? "IN_PROGRESS"
                : (existing?.status ?? "IN_PROGRESS"));

          const completedAt =
            finalStatus === "COMPLETED" ? (existing?.completedAt ?? now) : null;
          const finalPercent = finalStatus === "COMPLETED" ? 100 : nextPercent;

          const row = await tx.lessonProgress.upsert({
            where: {
              tenantId_userId_lessonId: {
                tenantId: input.tenantId,
                userId: input.userId,
                lessonId: input.lessonId,
              },
            },
            update: {
              status: finalStatus,
              watchedSeconds: nextWatched,
              lastPositionSeconds: nextPosition,
              completionPercent: finalPercent,
              completedAt,
              lastAccessedAt: now,
            },
            create: {
              tenantId: input.tenantId,
              userId: input.userId,
              courseId: input.courseId,
              lessonId: input.lessonId,
              status: finalStatus,
              watchedSeconds: nextWatched,
              lastPositionSeconds: nextPosition,
              completionPercent: finalPercent,
              completedAt,
              lastAccessedAt: now,
            },
          });

          return row as LessonProgressRecord;
        });
      },
      async listProgressForUserInCourse(tenantId, userId, courseId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const rows = await tx.lessonProgress.findMany({
            where: { tenantId, userId, courseId },
            orderBy: { lastAccessedAt: "desc" },
          });
          return rows as LessonProgressRecord[];
        });
      },
      async listProgressForUser(tenantId, userId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const rows = await tx.lessonProgress.findMany({
            where: { tenantId, userId },
            orderBy: { lastAccessedAt: "desc" },
          });
          return rows as LessonProgressRecord[];
        });
      },
      async listProgressForTenant(tenantId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const rows = await tx.lessonProgress.findMany({
            where: { tenantId },
            orderBy: { lastAccessedAt: "desc" },
          });
          return rows as LessonProgressRecord[];
        });
      },
    },

    assessments: {
      async listAssessmentsForCourse(tenantId, courseId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const rows = await tx.assessment.findMany({
            where: { tenantId, courseId },
            include: { questions: { orderBy: [{ position: "asc" }, { createdAt: "asc" }] } },
            orderBy: { createdAt: "asc" },
          });
          return rows as AssessmentRecord[];
        });
      },
      async listAssessmentsForTenant(tenantId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const rows = await tx.assessment.findMany({
            where: { tenantId },
            include: { questions: { orderBy: [{ position: "asc" }, { createdAt: "asc" }] } },
            orderBy: { createdAt: "desc" },
          });
          return rows as AssessmentRecord[];
        });
      },
      async findAssessmentByIdForTenant(tenantId, assessmentId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const row = await tx.assessment.findFirst({
            where: { id: assessmentId, tenantId },
            include: { questions: { orderBy: [{ position: "asc" }, { createdAt: "asc" }] } },
          });
          return row as AssessmentRecord | null;
        });
      },
      async createAssessment(input) {
        return withTenantRls(prisma, input.tenantId, enableRls, async (tx) => {
          const row = await tx.assessment.create({
            data: {
              tenantId: input.tenantId,
              courseId: input.courseId,
              lessonId: input.lessonId,
              title: input.title,
              description: input.description,
              kind: input.kind,
              passScorePercent: input.passScorePercent,
              timeLimitMinutes: input.timeLimitMinutes,
              maxAttempts: input.maxAttempts,
              isPublished: input.isPublished,
              createdByUserId: input.createdByUserId,
              ...(input.questions && input.questions.length > 0
                ? {
                    questions: {
                      create: input.questions.map((q, position) => ({
                        tenantId: input.tenantId,
                        questionType: q.questionType,
                        prompt: q.prompt,
                        options: q.options,
                        correctAnswer: q.correctAnswer,
                        points: q.points,
                        position,
                      })),
                    },
                  }
                : {}),
            },
            include: { questions: { orderBy: [{ position: "asc" }, { createdAt: "asc" }] } },
          });
          return row as AssessmentRecord;
        });
      },
      async updateAssessment(tenantId, assessmentId, patch) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const existing = await tx.assessment.findFirst({ where: { id: assessmentId, tenantId } });
          if (!existing) throw new NotFoundError("Assessment not found");
          const row = await tx.assessment.update({
            where: { id: assessmentId },
            data: {
              ...(patch.title !== undefined ? { title: patch.title } : {}),
              ...(patch.description !== undefined ? { description: patch.description } : {}),
              ...(patch.kind !== undefined ? { kind: patch.kind } : {}),
              ...(patch.passScorePercent !== undefined ? { passScorePercent: patch.passScorePercent } : {}),
              ...(patch.timeLimitMinutes !== undefined ? { timeLimitMinutes: patch.timeLimitMinutes } : {}),
              ...(patch.maxAttempts !== undefined ? { maxAttempts: patch.maxAttempts } : {}),
              ...(patch.isPublished !== undefined ? { isPublished: patch.isPublished } : {}),
            },
            include: { questions: { orderBy: [{ position: "asc" }, { createdAt: "asc" }] } },
          });
          return row as AssessmentRecord;
        });
      },
      async addQuestion(input) {
        return withTenantRls(prisma, input.tenantId, enableRls, async (tx) => {
          const existing = await tx.assessment.findFirst({
            where: { id: input.assessmentId, tenantId: input.tenantId },
          });
          if (!existing) throw new NotFoundError("Assessment not found");
          const agg = await tx.assessmentQuestion.aggregate({
            where: { tenantId: input.tenantId, assessmentId: input.assessmentId },
            _max: { position: true },
          });
          const position = (agg._max.position ?? -1) + 1;
          const row = await tx.assessmentQuestion.create({
            data: {
              tenantId: input.tenantId,
              assessmentId: input.assessmentId,
              questionType: input.questionType,
              prompt: input.prompt,
              options: input.options,
              correctAnswer: input.correctAnswer,
              points: input.points,
              position,
            },
          });
          return row as AssessmentQuestionRecord;
        });
      },
      async deleteQuestion(tenantId, assessmentId, questionId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const existing = await tx.assessmentQuestion.findFirst({
            where: { id: questionId, tenantId, assessmentId },
          });
          if (!existing) throw new NotFoundError("Question not found");
          await tx.assessmentQuestion.delete({ where: { id: questionId } });
        });
      },

      async createAttempt(input) {
        return withTenantRls(prisma, input.tenantId, enableRls, async (tx) => {
          const row = await tx.assessmentAttempt.create({
            data: {
              tenantId: input.tenantId,
              assessmentId: input.assessmentId,
              courseId: input.courseId,
              userId: input.userId,
              attemptNumber: input.attemptNumber,
              totalPoints: input.totalPoints,
              expiresAt: input.expiresAt,
            },
            include: {
              assessment: true,
              user: { include: { profile: true } },
            },
          });
          return {
            id: row.id,
            tenantId: row.tenantId,
            assessmentId: row.assessmentId,
            assessmentTitle: row.assessment.title,
            courseId: row.courseId,
            userId: row.userId,
            userEmail: row.user.email,
            userFullName: row.user.profile?.fullName ?? row.user.email,
            attemptNumber: row.attemptNumber,
            status: row.status,
            answers: (row.answersJson ?? {}) as Record<string, string>,
            questionScores: (row.questionScoresJson ?? {}) as Record<string, number>,
            earnedPoints: row.earnedPoints,
            totalPoints: row.totalPoints,
            scorePercent: row.scorePercent,
            passed: row.passed,
            feedback: row.feedback,
            gradedByUserId: row.gradedByUserId,
            startedAt: row.startedAt,
            expiresAt: row.expiresAt,
            submittedAt: row.submittedAt,
            gradedAt: row.gradedAt,
          } satisfies AssessmentAttemptRecord;
        });
      },
      async findAttemptByIdForTenant(tenantId, attemptId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const row = await tx.assessmentAttempt.findFirst({
            where: { id: attemptId, tenantId },
            include: { assessment: true, user: { include: { profile: true } } },
          });
          if (!row) return null;
          return {
            id: row.id,
            tenantId: row.tenantId,
            assessmentId: row.assessmentId,
            assessmentTitle: row.assessment.title,
            courseId: row.courseId,
            userId: row.userId,
            userEmail: row.user.email,
            userFullName: row.user.profile?.fullName ?? row.user.email,
            attemptNumber: row.attemptNumber,
            status: row.status,
            answers: (row.answersJson ?? {}) as Record<string, string>,
            questionScores: (row.questionScoresJson ?? {}) as Record<string, number>,
            earnedPoints: row.earnedPoints,
            totalPoints: row.totalPoints,
            scorePercent: row.scorePercent,
            passed: row.passed,
            feedback: row.feedback,
            gradedByUserId: row.gradedByUserId,
            startedAt: row.startedAt,
            expiresAt: row.expiresAt,
            submittedAt: row.submittedAt,
            gradedAt: row.gradedAt,
          };
        });
      },
      async listAttemptsForAssessment(tenantId, assessmentId, userId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const rows = await tx.assessmentAttempt.findMany({
            where: { tenantId, assessmentId, ...(userId ? { userId } : {}) },
            include: { assessment: true, user: { include: { profile: true } } },
            orderBy: { startedAt: "desc" },
          });
          return rows.map((row) => ({
            id: row.id,
            tenantId: row.tenantId,
            assessmentId: row.assessmentId,
            assessmentTitle: row.assessment.title,
            courseId: row.courseId,
            userId: row.userId,
            userEmail: row.user.email,
            userFullName: row.user.profile?.fullName ?? row.user.email,
            attemptNumber: row.attemptNumber,
            status: row.status,
            answers: (row.answersJson ?? {}) as Record<string, string>,
            questionScores: (row.questionScoresJson ?? {}) as Record<string, number>,
            earnedPoints: row.earnedPoints,
            totalPoints: row.totalPoints,
            scorePercent: row.scorePercent,
            passed: row.passed,
            feedback: row.feedback,
            gradedByUserId: row.gradedByUserId,
            startedAt: row.startedAt,
            expiresAt: row.expiresAt,
            submittedAt: row.submittedAt,
            gradedAt: row.gradedAt,
          }));
        });
      },
      async listAttemptsForTenant(tenantId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const rows = await tx.assessmentAttempt.findMany({
            where: { tenantId },
            include: { assessment: true, user: { include: { profile: true } } },
            orderBy: { startedAt: "desc" },
          });
          return rows.map((row) => ({
            id: row.id,
            tenantId: row.tenantId,
            assessmentId: row.assessmentId,
            assessmentTitle: row.assessment.title,
            courseId: row.courseId,
            userId: row.userId,
            userEmail: row.user.email,
            userFullName: row.user.profile?.fullName ?? row.user.email,
            attemptNumber: row.attemptNumber,
            status: row.status,
            answers: (row.answersJson ?? {}) as Record<string, string>,
            questionScores: (row.questionScoresJson ?? {}) as Record<string, number>,
            earnedPoints: row.earnedPoints,
            totalPoints: row.totalPoints,
            scorePercent: row.scorePercent,
            passed: row.passed,
            feedback: row.feedback,
            gradedByUserId: row.gradedByUserId,
            startedAt: row.startedAt,
            expiresAt: row.expiresAt,
            submittedAt: row.submittedAt,
            gradedAt: row.gradedAt,
          }));
        });
      },
      async updateAttempt(tenantId, attemptId, patch) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const existing = await tx.assessmentAttempt.findFirst({ where: { id: attemptId, tenantId } });
          if (!existing) throw new NotFoundError("Attempt not found");
          const row = await tx.assessmentAttempt.update({
            where: { id: attemptId },
            data: {
              ...(patch.status !== undefined ? { status: patch.status } : {}),
              ...(patch.answers !== undefined
                ? { answersJson: patch.answers as Prisma.InputJsonValue }
                : {}),
              ...(patch.questionScores !== undefined
                ? { questionScoresJson: patch.questionScores as Prisma.InputJsonValue }
                : {}),
              ...(patch.earnedPoints !== undefined ? { earnedPoints: patch.earnedPoints } : {}),
              ...(patch.totalPoints !== undefined ? { totalPoints: patch.totalPoints } : {}),
              ...(patch.scorePercent !== undefined ? { scorePercent: patch.scorePercent } : {}),
              ...(patch.passed !== undefined ? { passed: patch.passed } : {}),
              ...(patch.feedback !== undefined ? { feedback: patch.feedback } : {}),
              ...(patch.gradedByUserId !== undefined ? { gradedByUserId: patch.gradedByUserId } : {}),
              ...(patch.submittedAt !== undefined ? { submittedAt: patch.submittedAt } : {}),
              ...(patch.gradedAt !== undefined ? { gradedAt: patch.gradedAt } : {}),
            },
            include: { assessment: true, user: { include: { profile: true } } },
          });
          return {
            id: row.id,
            tenantId: row.tenantId,
            assessmentId: row.assessmentId,
            assessmentTitle: row.assessment.title,
            courseId: row.courseId,
            userId: row.userId,
            userEmail: row.user.email,
            userFullName: row.user.profile?.fullName ?? row.user.email,
            attemptNumber: row.attemptNumber,
            status: row.status,
            answers: (row.answersJson ?? {}) as Record<string, string>,
            questionScores: (row.questionScoresJson ?? {}) as Record<string, number>,
            earnedPoints: row.earnedPoints,
            totalPoints: row.totalPoints,
            scorePercent: row.scorePercent,
            passed: row.passed,
            feedback: row.feedback,
            gradedByUserId: row.gradedByUserId,
            startedAt: row.startedAt,
            expiresAt: row.expiresAt,
            submittedAt: row.submittedAt,
            gradedAt: row.gradedAt,
          };
        });
      },

      async issueCertificate(input) {
        return withTenantRls(prisma, input.tenantId, enableRls, async (tx) => {
          const existing = await tx.certificate.findUnique({
            where: {
              tenantId_userId_courseId: {
                tenantId: input.tenantId,
                userId: input.userId,
                courseId: input.courseId,
              },
            },
            include: {
              tenant: true,
              user: { include: { profile: true } },
              course: true,
            },
          });
          if (existing && existing.status === "ISSUED") {
            return {
              id: existing.id,
              tenantId: existing.tenantId,
              tenantName: existing.tenant.name,
              userId: existing.userId,
              userEmail: existing.user.email,
              userFullName: existing.user.profile?.fullName ?? existing.user.email,
              courseId: existing.courseId,
              courseTitle: existing.course.title,
              entitlementId: existing.entitlementId,
              certificateCode: existing.certificateCode,
              status: existing.status,
              issuedAt: existing.issuedAt,
              revokedAt: existing.revokedAt,
              revokedReason: existing.revokedReason,
            } satisfies CertificateRecord;
          }
          const row = await tx.certificate.upsert({
            where: {
              tenantId_userId_courseId: {
                tenantId: input.tenantId,
                userId: input.userId,
                courseId: input.courseId,
              },
            },
            update: {
              status: "ISSUED",
              entitlementId: input.entitlementId,
              issuedAt: new Date(),
              revokedAt: null,
              revokedReason: null,
            },
            create: {
              tenantId: input.tenantId,
              userId: input.userId,
              courseId: input.courseId,
              entitlementId: input.entitlementId,
              certificateCode: input.certificateCode,
              status: "ISSUED",
            },
            include: {
              tenant: true,
              user: { include: { profile: true } },
              course: true,
            },
          });
          return {
            id: row.id,
            tenantId: row.tenantId,
            tenantName: row.tenant.name,
            userId: row.userId,
            userEmail: row.user.email,
            userFullName: row.user.profile?.fullName ?? row.user.email,
            courseId: row.courseId,
            courseTitle: row.course.title,
            entitlementId: row.entitlementId,
            certificateCode: row.certificateCode,
            status: row.status,
            issuedAt: row.issuedAt,
            revokedAt: row.revokedAt,
            revokedReason: row.revokedReason,
          };
        });
      },
      async findCertificateByCode(code) {
        return withBypassRls(prisma, enableRls, async (tx) => {
          const row = await tx.certificate.findUnique({
            where: { certificateCode: code.toUpperCase() },
            include: {
              tenant: true,
              user: { include: { profile: true } },
              course: true,
            },
          });
          if (!row) return null;
          return {
            id: row.id,
            tenantId: row.tenantId,
            tenantName: row.tenant.name,
            userId: row.userId,
            userEmail: row.user.email,
            userFullName: row.user.profile?.fullName ?? row.user.email,
            courseId: row.courseId,
            courseTitle: row.course.title,
            entitlementId: row.entitlementId,
            certificateCode: row.certificateCode,
            status: row.status,
            issuedAt: row.issuedAt,
            revokedAt: row.revokedAt,
            revokedReason: row.revokedReason,
          };
        });
      },
      async listCertificatesForTenant(tenantId, userId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const rows = await tx.certificate.findMany({
            where: { tenantId, ...(userId ? { userId } : {}) },
            include: {
              tenant: true,
              user: { include: { profile: true } },
              course: true,
            },
            orderBy: { issuedAt: "desc" },
          });
          return rows.map((row) => ({
            id: row.id,
            tenantId: row.tenantId,
            tenantName: row.tenant.name,
            userId: row.userId,
            userEmail: row.user.email,
            userFullName: row.user.profile?.fullName ?? row.user.email,
            courseId: row.courseId,
            courseTitle: row.course.title,
            entitlementId: row.entitlementId,
            certificateCode: row.certificateCode,
            status: row.status,
            issuedAt: row.issuedAt,
            revokedAt: row.revokedAt,
            revokedReason: row.revokedReason,
          }));
        });
      },
    },

    notifications: {
      async create(input) {
        return withTenantRls(prisma, input.tenantId, enableRls, async (tx) => {
          const row = await tx.notification.create({
            data: {
              tenantId: input.tenantId,
              userId: input.userId,
              type: input.type,
              title: input.title,
              body: input.body,
              metadata: (input.metadata ?? {}) as Prisma.InputJsonValue,
            },
          });
          return {
            ...row,
            metadata: (row.metadata ?? {}) as Record<string, unknown>,
          } satisfies NotificationRecord;
        });
      },
      async listForUser(tenantId, userId, limit = 50) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const rows = await tx.notification.findMany({
            where: { tenantId, userId },
            orderBy: { createdAt: "desc" },
            take: limit,
          });
          return rows.map((row) => ({
            ...row,
            metadata: (row.metadata ?? {}) as Record<string, unknown>,
          }));
        });
      },
      async markRead(tenantId, userId, notificationId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const existing = await tx.notification.findFirst({
            where: { id: notificationId, tenantId, userId },
          });
          if (!existing) throw new NotFoundError("Notification not found");
          const row = await tx.notification.update({
            where: { id: notificationId },
            data: { readAt: existing.readAt ?? new Date() },
          });
          return {
            ...row,
            metadata: (row.metadata ?? {}) as Record<string, unknown>,
          };
        });
      },
      async markAllRead(tenantId, userId) {
        return withTenantRls(prisma, tenantId, enableRls, async (tx) => {
          const res = await tx.notification.updateMany({
            where: { tenantId, userId, readAt: null },
            data: { readAt: new Date() },
          });
          return res.count;
        });
      },
    },

    consents: {
      async record(input) {
        await prisma.consentRecord.create({
          data: {
            tenantId: input.tenantId ?? null,
            subjectUserId: input.subjectUserId,
            guardianUserId: input.guardianUserId ?? null,
            consentType: input.consentType,
            granted: input.granted,
            evidenceRef: input.evidenceRef ?? null,
            ipAddress: input.ipAddress ?? null,
          },
        });
      },
    },

    audit: {
      async append(input) {
        const row = await prisma.auditLog.create({
          data: {
            tenantId: input.tenantId ?? null,
            actorUserId: input.actorUserId ?? null,
            action: input.action,
            resourceType: input.resourceType,
            resourceId: input.resourceId ?? null,
            metadata: (input.metadata ?? {}) as Prisma.InputJsonValue,
            ipAddress: input.ipAddress ?? null,
          },
        });
        return {
          ...row,
          metadata: (row.metadata ?? {}) as Record<string, unknown>,
        };
      },
      async listForTenant(tenantId, limit = 50) {
        const rows = await prisma.auditLog.findMany({
          where: { tenantId },
          orderBy: { createdAt: "desc" },
          take: limit,
        });
        return rows.map((r) => ({ ...r, metadata: (r.metadata ?? {}) as Record<string, unknown> }));
      },
      async listAll(limit = 50) {
        const rows = await prisma.auditLog.findMany({
          orderBy: { createdAt: "desc" },
          take: limit,
        });
        return rows.map((r) => ({ ...r, metadata: (r.metadata ?? {}) as Record<string, unknown> }));
      },
      async query(filter) {
        const page = filter.page ?? 1;
        const pageSize = filter.pageSize ?? 25;
        const where: Prisma.AuditLogWhereInput = {
          ...(filter.tenantId !== undefined ? { tenantId: filter.tenantId } : {}),
          ...(filter.action ? { action: { contains: filter.action, mode: "insensitive" } } : {}),
          ...(filter.resourceType ? { resourceType: filter.resourceType } : {}),
          ...(filter.actorUserId ? { actorUserId: filter.actorUserId } : {}),
          ...(filter.search
            ? {
                OR: [
                  { action: { contains: filter.search, mode: "insensitive" } },
                  { resourceType: { contains: filter.search, mode: "insensitive" } },
                  { resourceId: { contains: filter.search, mode: "insensitive" } },
                ],
              }
            : {}),
        };
        const [totalItems, rows] = await Promise.all([
          prisma.auditLog.count({ where }),
          prisma.auditLog.findMany({
            where,
            orderBy: { createdAt: "desc" },
            skip: (page - 1) * pageSize,
            take: pageSize,
          }),
        ]);
        return {
          totalItems,
          items: rows.map((r) => ({ ...r, metadata: (r.metadata ?? {}) as Record<string, unknown> })),
        };
      },
    },

    checkHealth: async () => {
      try {
        await prisma.$queryRaw`SELECT 1`;
        return true;
      } catch {
        return false;
      }
    },
  };
}
