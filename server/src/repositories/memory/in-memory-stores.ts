import { randomUUID } from "node:crypto";
import type { LessonProgressStatus, PackageCourseSummary, TenantRole } from "@edu/types";
import { ConflictError, NotFoundError, ValidationError } from "../../core/errors.js";
import type {
  AssessmentAttemptRecord,
  AssessmentQuestionRecord,
  AssessmentRecord,
  AssessmentsRepository,
  AuditLogRecord,
  AuditRepository,
  CertificateRecord,
  CommercialRepository,
  ConsentRecordInput,
  ConsentRepository,
  CourseAssignmentDetailRecord,
  CourseAssignmentRecord,
  CourseEnrolmentRecord,
  CourseLessonRecord,
  CourseListFilter,
  CourseModuleRecord,
  CourseRecord,
  CourseRepository,
  EntitlementRecord,
  GuardianLinkDetailRecord,
  GuardianLinkRecord,
  InvitationRecord,
  LearningPackageRecord,
  LearningRepository,
  LessonAttachmentRecord,
  LessonProgressRecord,
  MembershipRecord,
  NotificationRecord,
  NotificationsRepository,
  PackageSnapshot,
  PasswordResetTokenRecord,
  PaymentRecord,
  PlatformStores,
  PlatformTenantSummaryRecord,
  SessionRecord,
  TenantMemberRecord,
  TenantRecord,
  TenantRepository,
  UserRecord,
  UserRepository,
} from "../contracts.js";

export function createInMemoryStores(): PlatformStores {
  const users = new Map<string, UserRecord>();
  const usersByEmail = new Map<string, string>();
  const sessions = new Map<string, SessionRecord>();
  const passwordResetTokens = new Map<string, PasswordResetTokenRecord>();
  const tenants = new Map<string, TenantRecord>();
  const tenantPlans = new Map<string, { planCode: string; subscriptionStatus: string }>();
  const tenantsBySlug = new Map<string, string>();
  const memberships = new Map<string, MembershipRecord>(); // key: `${tenantId}:${userId}`
  const invitations = new Map<string, InvitationRecord>();
  const courses = new Map<string, CourseRecord>();
  const courseAssignments = new Map<string, CourseAssignmentRecord>(); // key: `${tenantId}:${courseId}:${userId}`
  const courseModules = new Map<string, CourseModuleRecord>();
  const courseLessons = new Map<string, CourseLessonRecord>();
  const lessonAttachments = new Map<string, LessonAttachmentRecord>();
  const learningPackages = new Map<string, LearningPackageRecord>();
  const payments = new Map<string, PaymentRecord>();
  const entitlements = new Map<string, EntitlementRecord>(); // key: `${tenantId}:${userId}:${packageId}`
  const courseEnrolments = new Map<string, CourseEnrolmentRecord>(); // key: `${tenantId}:${userId}:${courseId}:${entitlementId}`
  const lessonProgress = new Map<string, LessonProgressRecord>(); // key: `${tenantId}:${userId}:${lessonId}`
  const assessments = new Map<string, AssessmentRecord>();
  const assessmentQuestions = new Map<string, AssessmentQuestionRecord>();
  const assessmentAttempts = new Map<string, AssessmentAttemptRecord>();
  const certificates = new Map<string, CertificateRecord>(); // key: `${tenantId}:${userId}:${courseId}`
  const notifications = new Map<string, NotificationRecord>();
  const webhookEvents = new Set<string>();
  const guardianLinks = new Map<string, GuardianLinkRecord>();
  const consents: Array<ConsentRecordInput & { id: string; createdAt: Date }> = [];
  const auditLogs: AuditLogRecord[] = [];

  const userRepo: UserRepository = {
    async findById(id) {
      return users.get(id) ?? null;
    },
    async findByEmail(email) {
      const id = usersByEmail.get(email.toLowerCase());
      return id ? (users.get(id) ?? null) : null;
    },
    async createUser(input) {
      const normalized = input.email.toLowerCase();
      if (usersByEmail.has(normalized)) {
        throw new ConflictError("Email address is already registered");
      }
      const user: UserRecord = {
        id: randomUUID(),
        email: normalized,
        passwordHash: input.passwordHash,
        fullName: input.fullName,
        phone: input.phone ?? null,
        isMinor: input.isMinor,
        dateOfBirth: input.dateOfBirth ?? null,
        mfaEnabled: false,
        mfaSecretEncrypted: null,
        status: "ACTIVE",
        platformRoles: input.platformRoles ?? [],
        createdAt: new Date(),
      };
      users.set(user.id, user);
      usersByEmail.set(normalized, user.id);
      return user;
    },
    async updateMfa(userId, mfaEnabled, mfaSecretEncrypted) {
      const user = users.get(userId);
      if (!user) throw new NotFoundError("User not found");
      user.mfaEnabled = mfaEnabled;
      user.mfaSecretEncrypted = mfaSecretEncrypted;
    },
    async updatePasswordHash(userId, passwordHash) {
      const user = users.get(userId);
      if (!user) throw new NotFoundError("User not found");
      user.passwordHash = passwordHash;
    },
    async createSession(input) {
      const session: SessionRecord = {
        id: randomUUID(),
        userId: input.userId,
        refreshTokenHash: input.refreshTokenHash,
        familyId: input.familyId,
        userAgent: input.userAgent,
        ipAddress: input.ipAddress,
        expiresAt: input.expiresAt,
        revokedAt: null,
        createdAt: new Date(),
      };
      sessions.set(session.id, session);
      return session;
    },
    async findSessionByRefreshHash(hash) {
      for (const s of sessions.values()) {
        if (s.refreshTokenHash === hash) return s;
      }
      return null;
    },
    async revokeSession(sessionId) {
      const s = sessions.get(sessionId);
      if (s && !s.revokedAt) s.revokedAt = new Date();
    },
    async revokeSessionFamily(familyId) {
      for (const s of sessions.values()) {
        if (s.familyId === familyId && !s.revokedAt) {
          s.revokedAt = new Date();
        }
      }
    },
    async revokeAllSessionsForUser(userId) {
      const now = new Date();
      for (const s of sessions.values()) {
        if (s.userId === userId && !s.revokedAt) {
          s.revokedAt = now;
        }
      }
    },
    async createPasswordResetToken(input) {
      const record: PasswordResetTokenRecord = {
        id: randomUUID(),
        userId: input.userId,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
        usedAt: null,
        createdAt: new Date(),
      };
      passwordResetTokens.set(record.tokenHash, record);
      return record;
    },
    async consumePasswordResetToken(tokenHash, now = new Date()) {
      const record = passwordResetTokens.get(tokenHash);
      if (!record || record.usedAt || record.expiresAt.getTime() <= now.getTime()) {
        return null;
      }
      record.usedAt = now;
      return record;
    },
  };

  const tenantRepo: TenantRepository = {
    async findById(tenantId) {
      return tenants.get(tenantId) ?? null;
    },
    async findBySlug(slug) {
      const id = tenantsBySlug.get(slug.toLowerCase());
      return id ? (tenants.get(id) ?? null) : null;
    },
    async listMembershipsForUser(userId) {
      const result: Array<{ tenant: TenantRecord; membership: MembershipRecord }> = [];
      for (const m of memberships.values()) {
        if (m.userId === userId && m.status === "ACTIVE") {
          const t = tenants.get(m.tenantId);
          if (t) result.push({ tenant: t, membership: m });
        }
      }
      return result;
    },
    async findMembership(tenantId, userId) {
      return memberships.get(`${tenantId}:${userId}`) ?? null;
    },
    async createTenantWithOwner(input) {
      const slug = input.slug.toLowerCase();
      if (tenantsBySlug.has(slug)) {
        throw new ConflictError("Tenant slug already exists");
      }
      const tenant: TenantRecord = {
        id: randomUUID(),
        name: input.name,
        slug,
        status: "ACTIVE",
        currency: "NGN",
        timezone: input.timezone,
        supportEmail: null,
        requireOfflineMakerChecker: false,
        gracePeriodDays: 7,
        allowMinorSelfSignup: false,
        paystackSubaccountCode: null,
        logoUrl: null,
        primaryColor: "#0f172a",
        accentColor: "#4f46e5",
        tagline: null,
        createdAt: new Date(),
      };
      tenants.set(tenant.id, tenant);
      tenantPlans.set(tenant.id, { planCode: input.planCode, subscriptionStatus: "TRIAL" });
      tenantsBySlug.set(slug, tenant.id);

      const membership: MembershipRecord = {
        id: randomUUID(),
        tenantId: tenant.id,
        userId: input.ownerUserId,
        status: "ACTIVE",
        roles: ["INSTITUTION_OWNER"],
        joinedAt: new Date(),
      };
      memberships.set(`${tenant.id}:${input.ownerUserId}`, membership);
      return tenant;
    },
    async updateTenant(tenantId, patch) {
      const tenant = tenants.get(tenantId);
      if (!tenant) throw new NotFoundError("Tenant not found");
      if (patch.name !== undefined) tenant.name = patch.name;
      if (patch.timezone !== undefined) tenant.timezone = patch.timezone;
      if (patch.supportEmail !== undefined) tenant.supportEmail = patch.supportEmail;
      if (patch.requireOfflineMakerChecker !== undefined) {
        tenant.requireOfflineMakerChecker = patch.requireOfflineMakerChecker;
      }
      if (patch.allowMinorSelfSignup !== undefined) {
        tenant.allowMinorSelfSignup = patch.allowMinorSelfSignup;
      }
      if (patch.paystackSubaccountCode !== undefined) {
        tenant.paystackSubaccountCode = patch.paystackSubaccountCode;
      }
      if (patch.gracePeriodDays !== undefined) {
        tenant.gracePeriodDays = patch.gracePeriodDays;
      }
      if (patch.logoUrl !== undefined) tenant.logoUrl = patch.logoUrl;
      if (patch.primaryColor !== undefined) tenant.primaryColor = patch.primaryColor;
      if (patch.accentColor !== undefined) tenant.accentColor = patch.accentColor;
      if (patch.tagline !== undefined) tenant.tagline = patch.tagline;
      if (patch.status !== undefined) tenant.status = patch.status;
      return tenant;
    },
    async listTenantUsers(tenantId) {
      const rows: TenantMemberRecord[] = [];
      for (const m of memberships.values()) {
        if (m.tenantId !== tenantId) continue;
        const u = users.get(m.userId);
        if (!u) continue;
        rows.push({
          userId: u.id,
          email: u.email,
          fullName: u.fullName,
          roles: [...m.roles],
          status: m.status,
          joinedAt: m.joinedAt,
        });
      }
      return rows.sort((a, b) => a.fullName.localeCompare(b.fullName));
    },
    async setMemberRoles(tenantId, userId, roles) {
      const membership = memberships.get(`${tenantId}:${userId}`);
      if (!membership) throw new NotFoundError("Tenant member not found");
      membership.roles = [...new Set(roles)];
    },
    async setMemberStatus(tenantId, userId, status) {
      const membership = memberships.get(`${tenantId}:${userId}`);
      if (!membership) throw new NotFoundError("Tenant member not found");
      membership.status = status;
      return membership;
    },
    async addMember(tenantId, userId, roles) {
      const key = `${tenantId}:${userId}`;
      const existing = memberships.get(key);
      if (existing) {
        existing.roles = [...new Set([...existing.roles, ...roles])];
        existing.status = "ACTIVE";
        return existing;
      }
      const created: MembershipRecord = {
        id: randomUUID(),
        tenantId,
        userId,
        status: "ACTIVE",
        roles: [...new Set(roles)],
        joinedAt: new Date(),
      };
      memberships.set(key, created);
      return created;
    },
    async createInvitation(input) {
      const inv: InvitationRecord = {
        id: randomUUID(),
        tenantId: input.tenantId,
        email: input.email.toLowerCase(),
        fullName: input.fullName,
        tokenHash: input.tokenHash,
        roleCodes: [...input.roleCodes],
        invitedByUserId: input.invitedByUserId,
        expiresAt: input.expiresAt,
        acceptedAt: null,
        revokedAt: null,
        createdAt: new Date(),
      };
      invitations.set(inv.id, inv);
      return inv;
    },
    async listInvitationsForTenant(tenantId) {
      return [...invitations.values()]
        .filter((inv) => inv.tenantId === tenantId)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    },
    async findInvitationByIdForTenant(tenantId, invitationId) {
      const inv = invitations.get(invitationId);
      if (!inv || inv.tenantId !== tenantId) return null;
      return inv;
    },
    async findInvitationByTokenHash(tokenHash) {
      for (const inv of invitations.values()) {
        if (inv.tokenHash === tokenHash) return inv;
      }
      return null;
    },
    async markInvitationAccepted(invitationId) {
      const inv = invitations.get(invitationId);
      if (inv) inv.acceptedAt = new Date();
    },
    async markInvitationRevoked(tenantId, invitationId) {
      const inv = invitations.get(invitationId);
      if (!inv || inv.tenantId !== tenantId) throw new NotFoundError("Invitation not found");
      inv.revokedAt = new Date();
      return inv;
    },
    async createGuardianLink(input) {
      const key = `${input.tenantId}:${input.guardianUserId}:${input.childUserId}`;
      const existing = guardianLinks.get(key);
      if (existing) {
        existing.relationship = input.relationship;
        existing.status = "ACTIVE";
        return existing;
      }
      const link: GuardianLinkRecord = {
        id: randomUUID(),
        tenantId: input.tenantId,
        guardianUserId: input.guardianUserId,
        childUserId: input.childUserId,
        relationship: input.relationship,
        status: "ACTIVE",
        createdAt: new Date(),
      };
      guardianLinks.set(key, link);
      return link;
    },
    async listGuardianLinksForTenant(tenantId) {
      const rows: GuardianLinkDetailRecord[] = [];
      for (const link of guardianLinks.values()) {
        if (link.tenantId !== tenantId) continue;
        const guardian = users.get(link.guardianUserId);
        const child = users.get(link.childUserId);
        if (!guardian || !child) continue;
        rows.push({
          id: link.id,
          guardianUserId: guardian.id,
          guardianEmail: guardian.email,
          guardianFullName: guardian.fullName,
          childUserId: child.id,
          childEmail: child.email,
          childFullName: child.fullName,
          relationship: link.relationship,
          status: link.status,
          createdAt: link.createdAt,
        });
      }
      return rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    },
    async revokeGuardianLink(tenantId, linkId) {
      for (const link of guardianLinks.values()) {
        if (link.id === linkId && link.tenantId === tenantId) {
          link.status = "REVOKED";
          return link;
        }
      }
      throw new NotFoundError("Guardian link not found");
    },
    async listLinkedChildren(tenantId, guardianUserId) {
      const out: Array<{
        childUserId: string;
        email: string;
        fullName: string;
        relationship: "PARENT" | "GUARDIAN";
      }> = [];
      for (const link of guardianLinks.values()) {
        if (link.tenantId === tenantId && link.guardianUserId === guardianUserId && link.status === "ACTIVE") {
          const child = users.get(link.childUserId);
          if (child) {
            out.push({
              childUserId: child.id,
              email: child.email,
              fullName: child.fullName,
              relationship: link.relationship,
            });
          }
        }
      }
      return out;
    },
    async getTenantStats(tenantId) {
      const now = Date.now();
      const sevenDaysAgo = now - 7 * 24 * 60 * 60 * 1000;
      let memberCount = 0;
      let activeMemberCount = 0;
      let suspendedMemberCount = 0;
      for (const m of memberships.values()) {
        if (m.tenantId !== tenantId) continue;
        memberCount += 1;
        if (m.status === "ACTIVE") activeMemberCount += 1;
        if (m.status === "SUSPENDED") suspendedMemberCount += 1;
      }
      let pendingInvitationCount = 0;
      for (const inv of invitations.values()) {
        if (
          inv.tenantId === tenantId &&
          !inv.acceptedAt &&
          !inv.revokedAt &&
          inv.expiresAt.getTime() > now
        ) {
          pendingInvitationCount += 1;
        }
      }
      let courseCount = 0;
      for (const c of courses.values()) {
        if (c.tenantId === tenantId) courseCount += 1;
      }
      let guardianLinkCount = 0;
      for (const l of guardianLinks.values()) {
        if (l.tenantId === tenantId && l.status === "ACTIVE") guardianLinkCount += 1;
      }
      const recentAuditCount = auditLogs.filter(
        (a) => a.tenantId === tenantId && a.createdAt.getTime() >= sevenDaysAgo,
      ).length;
      return {
        memberCount,
        activeMemberCount,
        suspendedMemberCount,
        pendingInvitationCount,
        courseCount,
        guardianLinkCount,
        recentAuditCount,
      };
    },
    async listAllTenants(filter) {
      const page = filter.page ?? 1;
      const pageSize = filter.pageSize ?? 25;
      const search = filter.search?.toLowerCase();
      const now = Date.now();

      const matched = [...tenants.values()]
        .filter((t) => {
          if (filter.status && t.status !== filter.status) return false;
          if (search && !t.name.toLowerCase().includes(search) && !t.slug.toLowerCase().includes(search)) {
            return false;
          }
          return true;
        })
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

      const totalItems = matched.length;
      const slice = matched.slice((page - 1) * pageSize, page * pageSize);

      const items: PlatformTenantSummaryRecord[] = slice.map((tenant) => {
        let memberCount = 0;
        for (const m of memberships.values()) {
          if (m.tenantId === tenant.id) memberCount += 1;
        }
        let courseCount = 0;
        for (const c of courses.values()) {
          if (c.tenantId === tenant.id) courseCount += 1;
        }
        let pendingInvitationCount = 0;
        for (const inv of invitations.values()) {
          if (
            inv.tenantId === tenant.id &&
            !inv.acceptedAt &&
            !inv.revokedAt &&
            inv.expiresAt.getTime() > now
          ) {
            pendingInvitationCount += 1;
          }
        }
        const plan = tenantPlans.get(tenant.id);
        return {
          tenant,
          planCode: plan?.planCode ?? null,
          subscriptionStatus: plan?.subscriptionStatus ?? null,
          memberCount,
          courseCount,
          pendingInvitationCount,
        };
      });

      return { items, totalItems };
    },
    async getTenantSummary(tenantId) {
      const tenant = tenants.get(tenantId);
      if (!tenant) return null;
      const stats = await tenantRepo.getTenantStats(tenantId);
      const plan = tenantPlans.get(tenantId);
      return {
        tenant,
        planCode: plan?.planCode ?? null,
        subscriptionStatus: plan?.subscriptionStatus ?? null,
        memberCount: stats.memberCount,
        courseCount: stats.courseCount,
        pendingInvitationCount: stats.pendingInvitationCount,
      };
    },
    async getPlatformStats() {
      const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
      let activeTenants = 0;
      let softFrozenTenants = 0;
      let suspendedTenants = 0;
      for (const t of tenants.values()) {
        if (t.status === "ACTIVE") activeTenants += 1;
        else if (t.status === "SOFT_FROZEN") softFrozenTenants += 1;
        else if (t.status === "SUSPENDED") suspendedTenants += 1;
      }
      const recentAuditCount = auditLogs.filter((a) => a.createdAt.getTime() >= sevenDaysAgo).length;
      return {
        totalTenants: tenants.size,
        activeTenants,
        softFrozenTenants,
        suspendedTenants,
        totalUsers: users.size,
        totalCourses: courses.size,
        recentAuditCount,
      };
    },
  };

  function enrichCourse(c: CourseRecord): CourseRecord {
    let moduleCount = 0;
    for (const m of courseModules.values()) {
      if (m.tenantId === c.tenantId && m.courseId === c.id) moduleCount += 1;
    }
    let lessonCount = 0;
    for (const l of courseLessons.values()) {
      if (l.tenantId === c.tenantId && l.courseId === c.id) lessonCount += 1;
    }
    return { ...c, moduleCount, lessonCount };
  }

  function matchesCourseFilter(c: CourseRecord, filter?: CourseListFilter): boolean {
    if (!filter) return true;
    if (filter.status && c.status !== filter.status) return false;
    if (filter.category && (c.category ?? "").toLowerCase() !== filter.category.toLowerCase()) {
      return false;
    }
    if (filter.search) {
      const q = filter.search.toLowerCase();
      const hay = `${c.title} ${c.slug} ${c.description ?? ""} ${c.category ?? ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }

  const courseRepo: CourseRepository = {
    async listAllForTenant(tenantId, filter) {
      return [...courses.values()]
        .filter((c) => c.tenantId === tenantId && matchesCourseFilter(c, filter))
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map(enrichCourse);
    },
    async listAssignedForUser(tenantId, userId, filter) {
      const assignedIds = new Set<string>();
      for (const a of courseAssignments.values()) {
        if (a.tenantId === tenantId && a.userId === userId) {
          assignedIds.add(a.courseId);
        }
      }
      return [...courses.values()]
        .filter(
          (c) => c.tenantId === tenantId && assignedIds.has(c.id) && matchesCourseFilter(c, filter),
        )
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map(enrichCourse);
    },
    async findByIdForTenant(tenantId, courseId) {
      const c = courses.get(courseId);
      if (!c || c.tenantId !== tenantId) return null;
      return enrichCourse(c);
    },
    async createCourse(input) {
      for (const existing of courses.values()) {
        if (existing.tenantId === input.tenantId && existing.slug === input.slug) {
          throw new ConflictError("Course slug already exists in this institution");
        }
      }
      const now = new Date();
      const course: CourseRecord = {
        id: randomUUID(),
        tenantId: input.tenantId,
        title: input.title,
        slug: input.slug,
        description: input.description,
        category: input.category ?? null,
        level: input.level ?? "ALL_LEVELS",
        thumbnailUrl: input.thumbnailUrl ?? null,
        estimatedDurationMinutes: input.estimatedDurationMinutes ?? null,
        status: "DRAFT",
        publishedAt: null,
        scheduledPublishAt: null,
        createdByUserId: input.createdByUserId,
        createdAt: now,
        updatedAt: now,
      };
      courses.set(course.id, course);
      return enrichCourse(course);
    },
    async updateCourse(tenantId, courseId, patch) {
      const c = courses.get(courseId);
      if (!c || c.tenantId !== tenantId) throw new NotFoundError("Course not found");
      if (patch.title !== undefined) c.title = patch.title;
      if (patch.description !== undefined) c.description = patch.description;
      if (patch.category !== undefined) c.category = patch.category;
      if (patch.level !== undefined) c.level = patch.level;
      if (patch.thumbnailUrl !== undefined) c.thumbnailUrl = patch.thumbnailUrl;
      if (patch.estimatedDurationMinutes !== undefined) {
        c.estimatedDurationMinutes = patch.estimatedDurationMinutes;
      }
      if (patch.status !== undefined) c.status = patch.status;
      if (patch.publishedAt !== undefined) c.publishedAt = patch.publishedAt;
      if (patch.scheduledPublishAt !== undefined) c.scheduledPublishAt = patch.scheduledPublishAt;
      c.updatedAt = new Date();
      return enrichCourse(c);
    },
    async assignStaff(input) {
      const key = `${input.tenantId}:${input.courseId}:${input.userId}`;
      const record: CourseAssignmentRecord = {
        id: randomUUID(),
        tenantId: input.tenantId,
        courseId: input.courseId,
        userId: input.userId,
        assignmentRole: input.assignmentRole,
        assignedByUserId: input.assignedByUserId,
        createdAt: new Date(),
      };
      courseAssignments.set(key, record);
      return record;
    },
    async listAssignmentsForCourse(tenantId, courseId) {
      const out: CourseAssignmentDetailRecord[] = [];
      for (const a of courseAssignments.values()) {
        if (a.tenantId !== tenantId || a.courseId !== courseId) continue;
        const u = users.get(a.userId);
        if (!u) continue;
        out.push({
          ...a,
          email: u.email,
          fullName: u.fullName,
        });
      }
      return out.sort((a, b) => a.fullName.localeCompare(b.fullName));
    },
    async removeStaffAssignment(tenantId, courseId, userId) {
      const key = `${tenantId}:${courseId}:${userId}`;
      if (!courseAssignments.has(key)) {
        throw new NotFoundError("Staff assignment not found");
      }
      courseAssignments.delete(key);
    },
    async isUserAssignedToCourse(tenantId, courseId, userId) {
      return courseAssignments.has(`${tenantId}:${courseId}:${userId}`);
    },

    async listModulesForCourse(tenantId, courseId) {
      return [...courseModules.values()]
        .filter((m) => m.tenantId === tenantId && m.courseId === courseId)
        .sort((a, b) => a.position - b.position || a.createdAt.getTime() - b.createdAt.getTime());
    },
    async findModuleByIdForCourse(tenantId, courseId, moduleId) {
      const m = courseModules.get(moduleId);
      if (!m || m.tenantId !== tenantId || m.courseId !== courseId) return null;
      return m;
    },
    async createModule(input) {
      const existing = [...courseModules.values()].filter(
        (m) => m.tenantId === input.tenantId && m.courseId === input.courseId,
      );
      const nextPosition = existing.reduce((max, m) => Math.max(max, m.position), -1) + 1;
      const now = new Date();
      const mod: CourseModuleRecord = {
        id: randomUUID(),
        tenantId: input.tenantId,
        courseId: input.courseId,
        title: input.title,
        description: input.description,
        position: nextPosition,
        isPublished: input.isPublished,
        createdAt: now,
        updatedAt: now,
      };
      courseModules.set(mod.id, mod);
      return mod;
    },
    async updateModule(tenantId, courseId, moduleId, patch) {
      const m = courseModules.get(moduleId);
      if (!m || m.tenantId !== tenantId || m.courseId !== courseId) {
        throw new NotFoundError("Course module not found");
      }
      if (patch.title !== undefined) m.title = patch.title;
      if (patch.description !== undefined) m.description = patch.description;
      if (patch.isPublished !== undefined) m.isPublished = patch.isPublished;
      m.updatedAt = new Date();
      return m;
    },
    async deleteModule(tenantId, courseId, moduleId) {
      const m = courseModules.get(moduleId);
      if (!m || m.tenantId !== tenantId || m.courseId !== courseId) {
        throw new NotFoundError("Course module not found");
      }
      courseModules.delete(moduleId);
      for (const [lid, l] of courseLessons.entries()) {
        if (l.tenantId === tenantId && l.moduleId === moduleId) {
          courseLessons.delete(lid);
          for (const [aid, a] of lessonAttachments.entries()) {
            if (a.tenantId === tenantId && a.lessonId === lid) {
              lessonAttachments.delete(aid);
            }
          }
        }
      }
    },
    async reorderModules(tenantId, courseId, moduleIds) {
      const existing = [...courseModules.values()].filter(
        (m) => m.tenantId === tenantId && m.courseId === courseId,
      );
      const uniqueIds = new Set(moduleIds);
      if (uniqueIds.size !== moduleIds.length || uniqueIds.size !== existing.length) {
        throw new ValidationError("moduleIds must contain every module in this course exactly once");
      }
      for (const id of moduleIds) {
        const m = courseModules.get(id);
        if (!m || m.tenantId !== tenantId || m.courseId !== courseId) {
          throw new ValidationError("All moduleIds must belong to this course");
        }
      }
      const now = new Date();
      moduleIds.forEach((id, index) => {
        const m = courseModules.get(id)!;
        m.position = index;
        m.updatedAt = now;
      });
      return courseRepo.listModulesForCourse(tenantId, courseId);
    },

    async listLessonsForCourse(tenantId, courseId) {
      return [...courseLessons.values()]
        .filter((l) => l.tenantId === tenantId && l.courseId === courseId)
        .sort((a, b) => a.position - b.position || a.createdAt.getTime() - b.createdAt.getTime());
    },
    async findLessonByIdForCourse(tenantId, courseId, lessonId) {
      const l = courseLessons.get(lessonId);
      if (!l || l.tenantId !== tenantId || l.courseId !== courseId) return null;
      return l;
    },
    async createLesson(input) {
      const mod = courseModules.get(input.moduleId);
      if (!mod || mod.tenantId !== input.tenantId || mod.courseId !== input.courseId) {
        throw new NotFoundError("Course module not found");
      }
      const existing = [...courseLessons.values()].filter(
        (l) => l.tenantId === input.tenantId && l.moduleId === input.moduleId,
      );
      const nextPosition = existing.reduce((max, l) => Math.max(max, l.position), -1) + 1;
      const now = new Date();
      const lesson: CourseLessonRecord = {
        id: randomUUID(),
        tenantId: input.tenantId,
        courseId: input.courseId,
        moduleId: input.moduleId,
        title: input.title,
        contentType: input.contentType,
        summary: input.summary,
        bodyMarkdown: input.bodyMarkdown,
        durationMinutes: input.durationMinutes,
        isFreePreview: input.isFreePreview,
        position: nextPosition,
        videoProvider: input.videoProvider,
        streamVideoUid: input.streamVideoUid,
        videoPlaybackUrl: input.videoPlaybackUrl,
        createdAt: now,
        updatedAt: now,
      };
      courseLessons.set(lesson.id, lesson);
      return lesson;
    },
    async updateLesson(tenantId, courseId, lessonId, patch) {
      const l = courseLessons.get(lessonId);
      if (!l || l.tenantId !== tenantId || l.courseId !== courseId) {
        throw new NotFoundError("Course lesson not found");
      }
      if (patch.moduleId !== undefined && patch.moduleId !== l.moduleId) {
        const targetMod = courseModules.get(patch.moduleId);
        if (!targetMod || targetMod.tenantId !== tenantId || targetMod.courseId !== courseId) {
          throw new NotFoundError("Target module not found in this course");
        }
        const existingInTarget = [...courseLessons.values()].filter(
          (item) => item.tenantId === tenantId && item.moduleId === patch.moduleId,
        );
        l.moduleId = patch.moduleId;
        l.position = existingInTarget.reduce((max, item) => Math.max(max, item.position), -1) + 1;
      }
      if (patch.title !== undefined) l.title = patch.title;
      if (patch.contentType !== undefined) l.contentType = patch.contentType;
      if (patch.summary !== undefined) l.summary = patch.summary;
      if (patch.bodyMarkdown !== undefined) l.bodyMarkdown = patch.bodyMarkdown;
      if (patch.durationMinutes !== undefined) l.durationMinutes = patch.durationMinutes;
      if (patch.isFreePreview !== undefined) l.isFreePreview = patch.isFreePreview;
      if (patch.videoProvider !== undefined) l.videoProvider = patch.videoProvider;
      if (patch.streamVideoUid !== undefined) l.streamVideoUid = patch.streamVideoUid;
      if (patch.videoPlaybackUrl !== undefined) l.videoPlaybackUrl = patch.videoPlaybackUrl;
      l.updatedAt = new Date();
      return l;
    },
    async deleteLesson(tenantId, courseId, lessonId) {
      const l = courseLessons.get(lessonId);
      if (!l || l.tenantId !== tenantId || l.courseId !== courseId) {
        throw new NotFoundError("Course lesson not found");
      }
      courseLessons.delete(lessonId);
      for (const [aid, a] of lessonAttachments.entries()) {
        if (a.tenantId === tenantId && a.lessonId === lessonId) {
          lessonAttachments.delete(aid);
        }
      }
    },
    async reorderLessons(tenantId, courseId, moduleId, lessonIds) {
      const mod = courseModules.get(moduleId);
      if (!mod || mod.tenantId !== tenantId || mod.courseId !== courseId) {
        throw new NotFoundError("Course module not found");
      }
      const existing = [...courseLessons.values()].filter(
        (l) => l.tenantId === tenantId && l.courseId === courseId && l.moduleId === moduleId,
      );
      const uniqueIds = new Set(lessonIds);
      if (uniqueIds.size !== lessonIds.length || uniqueIds.size !== existing.length) {
        throw new ValidationError("lessonIds must contain every lesson in this module exactly once");
      }
      for (const id of lessonIds) {
        const l = courseLessons.get(id);
        if (!l || l.tenantId !== tenantId || l.courseId !== courseId || l.moduleId !== moduleId) {
          throw new ValidationError("All lessonIds must belong to this module");
        }
      }
      const now = new Date();
      lessonIds.forEach((id, index) => {
        const l = courseLessons.get(id)!;
        l.position = index;
        l.updatedAt = now;
      });
      return existing.sort((a, b) => a.position - b.position);
    },

    async listAttachmentsForCourse(tenantId, courseId) {
      return [...lessonAttachments.values()]
        .filter((a) => a.tenantId === tenantId && a.courseId === courseId)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    },
    async createAttachment(input) {
      const l = courseLessons.get(input.lessonId);
      if (!l || l.tenantId !== input.tenantId || l.courseId !== input.courseId) {
        throw new NotFoundError("Course lesson not found");
      }
      const attachment: LessonAttachmentRecord = {
        id: randomUUID(),
        tenantId: input.tenantId,
        courseId: input.courseId,
        lessonId: input.lessonId,
        title: input.title,
        fileName: input.fileName,
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes,
        storageProvider: input.storageProvider,
        storageKey: input.storageKey,
        publicUrl: input.publicUrl,
        uploadedByUserId: input.uploadedByUserId,
        createdAt: new Date(),
      };
      lessonAttachments.set(attachment.id, attachment);
      return attachment;
    },
    async deleteAttachment(tenantId, courseId, lessonId, attachmentId) {
      const a = lessonAttachments.get(attachmentId);
      if (!a || a.tenantId !== tenantId || a.courseId !== courseId || a.lessonId !== lessonId) {
        throw new NotFoundError("Lesson attachment not found");
      }
      lessonAttachments.delete(attachmentId);
    },
  };

  function buildPackageCourses(tenantId: string, courseIds: string[]): PackageCourseSummary[] {
    const out: PackageCourseSummary[] = [];
    for (const cid of courseIds) {
      const c = courses.get(cid);
      if (c && c.tenantId === tenantId) {
        out.push({ id: c.id, title: c.title, slug: c.slug, status: c.status });
      }
    }
    return out;
  }

  function hydratePackage(pkg: LearningPackageRecord): LearningPackageRecord {
    return {
      ...pkg,
      courseIds: [...pkg.courseIds],
      courses: buildPackageCourses(pkg.tenantId, pkg.courseIds),
    };
  }

  function hydratePayment(p: PaymentRecord): PaymentRecord {
    const pkg = learningPackages.get(p.packageId);
    const student = users.get(p.studentUserId);
    return {
      ...p,
      packageName: pkg?.name ?? p.packageSnapshot.name,
      studentEmail: student?.email ?? p.studentEmail,
      studentFullName: student?.fullName ?? p.studentFullName,
    };
  }

  function hydrateEntitlement(e: EntitlementRecord): EntitlementRecord {
    const pkg = learningPackages.get(e.packageId);
    const user = users.get(e.userId);
    const courseIds = new Set<string>(pkg?.courseIds ?? e.courseIds);
    for (const enr of courseEnrolments.values()) {
      if (enr.entitlementId === e.id) courseIds.add(enr.courseId);
    }
    return {
      ...e,
      userEmail: user?.email ?? e.userEmail,
      userFullName: user?.fullName ?? e.userFullName,
      packageName: pkg?.name ?? e.packageName,
      courseIds: [...courseIds],
    };
  }

  const commercialRepo: CommercialRepository = {
    async listPackagesForTenant(tenantId, options) {
      return [...learningPackages.values()]
        .filter((p) => p.tenantId === tenantId && (!options?.activeOnly || p.isActive))
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map(hydratePackage);
    },
    async findPackageByIdForTenant(tenantId, packageId) {
      const pkg = learningPackages.get(packageId);
      if (!pkg || pkg.tenantId !== tenantId) return null;
      return hydratePackage(pkg);
    },
    async createPackage(input) {
      const slug = input.slug.toLowerCase();
      for (const existing of learningPackages.values()) {
        if (existing.tenantId === input.tenantId && existing.slug === slug) {
          throw new ConflictError("Package slug already exists in this institution");
        }
      }
      const uniqueCourseIds = [...new Set(input.courseIds)];
      for (const cid of uniqueCourseIds) {
        const c = courses.get(cid);
        if (!c || c.tenantId !== input.tenantId) {
          throw new ValidationError("All courseIds must belong to this tenant");
        }
      }
      const now = new Date();
      const pkg: LearningPackageRecord = {
        id: randomUUID(),
        tenantId: input.tenantId,
        name: input.name,
        slug,
        description: input.description,
        priceKobo: input.priceKobo,
        currency: "NGN",
        accessMode: input.accessMode,
        durationDays: input.durationDays,
        cohortStartAt: input.cohortStartAt,
        cohortEndAt: input.cohortEndAt,
        isActive: input.isActive,
        courseIds: uniqueCourseIds,
        courses: buildPackageCourses(input.tenantId, uniqueCourseIds),
        createdAt: now,
        updatedAt: now,
      };
      learningPackages.set(pkg.id, pkg);
      return hydratePackage(pkg);
    },
    async updatePackage(tenantId, packageId, patch) {
      const pkg = learningPackages.get(packageId);
      if (!pkg || pkg.tenantId !== tenantId) throw new NotFoundError("Learning package not found");
      if (patch.courseIds !== undefined) {
        const uniqueCourseIds = [...new Set(patch.courseIds)];
        for (const cid of uniqueCourseIds) {
          const c = courses.get(cid);
          if (!c || c.tenantId !== tenantId) {
            throw new ValidationError("All courseIds must belong to this tenant");
          }
        }
        pkg.courseIds = uniqueCourseIds;
      }
      if (patch.name !== undefined) pkg.name = patch.name;
      if (patch.description !== undefined) pkg.description = patch.description;
      if (patch.priceKobo !== undefined) pkg.priceKobo = patch.priceKobo;
      if (patch.accessMode !== undefined) pkg.accessMode = patch.accessMode;
      if (patch.durationDays !== undefined) pkg.durationDays = patch.durationDays;
      if (patch.cohortStartAt !== undefined) pkg.cohortStartAt = patch.cohortStartAt;
      if (patch.cohortEndAt !== undefined) pkg.cohortEndAt = patch.cohortEndAt;
      if (patch.isActive !== undefined) pkg.isActive = patch.isActive;
      pkg.updatedAt = new Date();
      return hydratePackage(pkg);
    },

    async createPayment(input) {
      for (const existing of payments.values()) {
        if (existing.reference === input.reference) {
          throw new ConflictError("Payment reference already exists");
        }
      }
      const pkg = learningPackages.get(input.packageId);
      const student = users.get(input.studentUserId);
      const now = new Date();
      const record: PaymentRecord = {
        id: randomUUID(),
        tenantId: input.tenantId,
        packageId: input.packageId,
        packageName: pkg?.name ?? input.packageSnapshot.name,
        studentUserId: input.studentUserId,
        studentEmail: student?.email ?? "",
        studentFullName: student?.fullName ?? "",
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
        makerUserId: null,
        makerVerifiedAt: null,
        approvedByUserId: null,
        approvedAt: null,
        rejectedReason: null,
        refundedAt: null,
        refundReason: null,
        packageSnapshot: input.packageSnapshot,
        createdAt: now,
        updatedAt: now,
      };
      payments.set(record.id, record);
      return hydratePayment(record);
    },
    async findPaymentByIdForTenant(tenantId, paymentId) {
      const p = payments.get(paymentId);
      if (!p || p.tenantId !== tenantId) return null;
      return hydratePayment(p);
    },
    async findPaymentByReference(reference) {
      for (const p of payments.values()) {
        if (p.reference === reference) return hydratePayment(p);
      }
      return null;
    },
    async listPaymentsForTenant(tenantId, filter) {
      return [...payments.values()]
        .filter((p) => {
          if (p.tenantId !== tenantId) return false;
          if (filter?.status && p.status !== filter.status) return false;
          if (filter?.method && p.method !== filter.method) return false;
          if (filter?.studentUserId && p.studentUserId !== filter.studentUserId) return false;
          return true;
        })
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map(hydratePayment);
    },
    async updatePayment(tenantId, paymentId, patch) {
      const p = payments.get(paymentId);
      if (!p || p.tenantId !== tenantId) throw new NotFoundError("Payment not found");
      if (patch.status !== undefined) p.status = patch.status;
      if (patch.makerUserId !== undefined) p.makerUserId = patch.makerUserId;
      if (patch.makerVerifiedAt !== undefined) p.makerVerifiedAt = patch.makerVerifiedAt;
      if (patch.approvedByUserId !== undefined) p.approvedByUserId = patch.approvedByUserId;
      if (patch.approvedAt !== undefined) p.approvedAt = patch.approvedAt;
      if (patch.rejectedReason !== undefined) p.rejectedReason = patch.rejectedReason;
      if (patch.refundedAt !== undefined) p.refundedAt = patch.refundedAt;
      if (patch.refundReason !== undefined) p.refundReason = patch.refundReason;
      if (patch.notes !== undefined) p.notes = patch.notes;
      p.updatedAt = new Date();
      return hydratePayment(p);
    },

    async grantOrExtendEntitlement(input) {
      const now = input.now ?? new Date();
      const key = `${input.tenantId}:${input.userId}:${input.packageId}`;
      const existing = entitlements.get(key);
      const isCurrentlyActive =
        existing !== undefined &&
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

      const user = users.get(input.userId);
      const pkg = learningPackages.get(input.packageId);
      let ent: EntitlementRecord;
      if (existing) {
        existing.status = "ACTIVE";
        existing.startsAt = startsAt;
        existing.expiresAt = expiresAt;
        existing.lastPaymentId = input.paymentId;
        existing.revokedAt = null;
        existing.revokedReason = null;
        existing.courseIds = [...new Set([...existing.courseIds, ...input.courseIds])];
        existing.updatedAt = now;
        ent = existing;
      } else {
        ent = {
          id: randomUUID(),
          tenantId: input.tenantId,
          userId: input.userId,
          userEmail: user?.email ?? "",
          userFullName: user?.fullName ?? "",
          packageId: input.packageId,
          packageName: pkg?.name ?? "",
          status: "ACTIVE",
          startsAt,
          expiresAt,
          lastPaymentId: input.paymentId,
          revokedAt: null,
          revokedReason: null,
          courseIds: [...new Set(input.courseIds)],
          createdAt: now,
          updatedAt: now,
        };
        entitlements.set(key, ent);
      }

      const enrolmentsOut: CourseEnrolmentRecord[] = [];
      for (const cid of new Set(input.courseIds)) {
        const c = courses.get(cid);
        if (!c || c.tenantId !== input.tenantId) continue;
        const enrKey = `${input.tenantId}:${input.userId}:${cid}:${ent.id}`;
        const existingEnr = courseEnrolments.get(enrKey);
        if (existingEnr) {
          existingEnr.status = "ACTIVE";
          existingEnr.expiresAt = expiresAt;
          existingEnr.revokedAt = null;
          enrolmentsOut.push({ ...existingEnr, courseTitle: c.title, courseSlug: c.slug });
        } else {
          const createdEnr: CourseEnrolmentRecord = {
            id: randomUUID(),
            tenantId: input.tenantId,
            userId: input.userId,
            courseId: cid,
            courseTitle: c.title,
            courseSlug: c.slug,
            entitlementId: ent.id,
            status: "ACTIVE",
            enrolledAt: now,
            expiresAt,
            revokedAt: null,
          };
          courseEnrolments.set(enrKey, createdEnr);
          enrolmentsOut.push({ ...createdEnr });
        }
      }

      return { entitlement: hydrateEntitlement(ent), enrolments: enrolmentsOut };
    },

    async revokeEntitlementByPayment(tenantId, paymentId, reason, now = new Date()) {
      const payment = payments.get(paymentId);
      if (!payment || payment.tenantId !== tenantId) {
        return { entitlement: null, revokedEnrolmentCount: 0, revokedCertificateCount: 0 };
      }
      const key = `${tenantId}:${payment.studentUserId}:${payment.packageId}`;
      const ent = entitlements.get(key);
      if (!ent) {
        return { entitlement: null, revokedEnrolmentCount: 0, revokedCertificateCount: 0 };
      }
      ent.status = "REVOKED";
      ent.revokedAt = now;
      ent.revokedReason = reason;
      ent.updatedAt = now;

      let revokedEnrolmentCount = 0;
      const affectedCourseIds = new Set<string>(ent.courseIds);
      for (const enr of courseEnrolments.values()) {
        if (enr.tenantId === tenantId && enr.entitlementId === ent.id) {
          affectedCourseIds.add(enr.courseId);
          if (enr.status !== "REVOKED") {
            enr.status = "REVOKED";
            enr.revokedAt = now;
            revokedEnrolmentCount += 1;
          }
        }
      }

      let revokedCertificateCount = 0;
      for (const cert of certificates.values()) {
        if (
          cert.tenantId === tenantId &&
          cert.userId === payment.studentUserId &&
          cert.status === "ISSUED" &&
          (cert.entitlementId === ent.id || affectedCourseIds.has(cert.courseId))
        ) {
          cert.status = "REVOKED";
          cert.revokedAt = now;
          cert.revokedReason = reason;
          revokedCertificateCount += 1;
        }
      }

      return { entitlement: hydrateEntitlement(ent), revokedEnrolmentCount, revokedCertificateCount };
    },

    async listEntitlementsForTenant(tenantId, filter) {
      return [...entitlements.values()]
        .filter((e) => {
          if (e.tenantId !== tenantId) return false;
          if (filter?.status && e.status !== filter.status) return false;
          if (filter?.userId && e.userId !== filter.userId) return false;
          return true;
        })
        .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
        .map(hydrateEntitlement);
    },

    async listEnrolmentsForUser(tenantId, userId) {
      const out: CourseEnrolmentRecord[] = [];
      for (const enr of courseEnrolments.values()) {
        if (enr.tenantId !== tenantId || enr.userId !== userId) continue;
        const c = courses.get(enr.courseId);
        out.push({
          ...enr,
          courseTitle: c?.title ?? enr.courseTitle,
          courseSlug: c?.slug ?? enr.courseSlug,
        });
      }
      return out.sort((a, b) => b.enrolledAt.getTime() - a.enrolledAt.getTime());
    },

    async listEnrolmentsForTenant(tenantId) {
      const out: CourseEnrolmentRecord[] = [];
      for (const enr of courseEnrolments.values()) {
        if (enr.tenantId !== tenantId) continue;
        const c = courses.get(enr.courseId);
        out.push({
          ...enr,
          courseTitle: c?.title ?? enr.courseTitle,
          courseSlug: c?.slug ?? enr.courseSlug,
        });
      }
      return out.sort((a, b) => b.enrolledAt.getTime() - a.enrolledAt.getTime());
    },

    async sweepExpiredEntitlements(options) {
      const now = options?.now ?? new Date();
      let expiredEntitlementCount = 0;
      let expiredEnrolmentCount = 0;
      const expiredIds = new Set<string>();

      for (const ent of entitlements.values()) {
        if (options?.tenantId && ent.tenantId !== options.tenantId) continue;
        if (ent.status === "ACTIVE" && ent.expiresAt.getTime() <= now.getTime()) {
          ent.status = "EXPIRED";
          ent.updatedAt = now;
          expiredIds.add(ent.id);
          expiredEntitlementCount += 1;
        }
      }
      for (const enr of courseEnrolments.values()) {
        if (options?.tenantId && enr.tenantId !== options.tenantId) continue;
        if (
          enr.status === "ACTIVE" &&
          (expiredIds.has(enr.entitlementId) || enr.expiresAt.getTime() <= now.getTime())
        ) {
          enr.status = "EXPIRED";
          expiredEnrolmentCount += 1;
        }
      }
      return { expiredEntitlementCount, expiredEnrolmentCount };
    },

    async recordWebhookEventOnce(provider, eventKey) {
      const fullKey = `${provider}:${eventKey}`;
      if (webhookEvents.has(fullKey)) return false;
      webhookEvents.add(fullKey);
      return true;
    },
  };

  const learningRepo: LearningRepository = {
    async upsertLessonProgress(input) {
      const now = input.now ?? new Date();
      const key = `${input.tenantId}:${input.userId}:${input.lessonId}`;
      const existing = lessonProgress.get(key);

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

      if (existing) {
        existing.status = finalStatus;
        existing.watchedSeconds = nextWatched;
        existing.lastPositionSeconds = nextPosition;
        existing.completionPercent = finalStatus === "COMPLETED" ? 100 : nextPercent;
        existing.completedAt = completedAt;
        existing.lastAccessedAt = now;
        existing.updatedAt = now;
        return { ...existing };
      }

      const created: LessonProgressRecord = {
        id: randomUUID(),
        tenantId: input.tenantId,
        userId: input.userId,
        courseId: input.courseId,
        lessonId: input.lessonId,
        status: finalStatus,
        watchedSeconds: nextWatched,
        lastPositionSeconds: nextPosition,
        completionPercent: finalStatus === "COMPLETED" ? 100 : nextPercent,
        completedAt,
        lastAccessedAt: now,
        updatedAt: now,
      };
      lessonProgress.set(key, created);
      return { ...created };
    },
    async listProgressForUserInCourse(tenantId, userId, courseId) {
      return [...lessonProgress.values()]
        .filter((p) => p.tenantId === tenantId && p.userId === userId && p.courseId === courseId)
        .sort((a, b) => b.lastAccessedAt.getTime() - a.lastAccessedAt.getTime())
        .map((p) => ({ ...p }));
    },
    async listProgressForUser(tenantId, userId) {
      return [...lessonProgress.values()]
        .filter((p) => p.tenantId === tenantId && p.userId === userId)
        .sort((a, b) => b.lastAccessedAt.getTime() - a.lastAccessedAt.getTime())
        .map((p) => ({ ...p }));
    },
    async listProgressForTenant(tenantId) {
      return [...lessonProgress.values()]
        .filter((p) => p.tenantId === tenantId)
        .sort((a, b) => b.lastAccessedAt.getTime() - a.lastAccessedAt.getTime())
        .map((p) => ({ ...p }));
    },
  };

  function hydrateAssessment(a: AssessmentRecord): AssessmentRecord {
    const qs = [...assessmentQuestions.values()]
      .filter((q) => q.tenantId === a.tenantId && q.assessmentId === a.id)
      .sort((x, y) => x.position - y.position || x.createdAt.getTime() - y.createdAt.getTime())
      .map((q) => ({ ...q, options: [...q.options] }));
    return { ...a, questions: qs };
  }

  function hydrateAttempt(att: AssessmentAttemptRecord): AssessmentAttemptRecord {
    const a = assessments.get(att.assessmentId);
    const u = users.get(att.userId);
    return {
      ...att,
      assessmentTitle: a?.title ?? att.assessmentTitle,
      userEmail: u?.email ?? att.userEmail,
      userFullName: u?.fullName ?? att.userFullName,
      answers: { ...att.answers },
      questionScores: { ...att.questionScores },
    };
  }

  function hydrateCertificate(c: CertificateRecord): CertificateRecord {
    const t = tenants.get(c.tenantId);
    const u = users.get(c.userId);
    const course = courses.get(c.courseId);
    return {
      ...c,
      tenantName: t?.name ?? c.tenantName,
      userEmail: u?.email ?? c.userEmail,
      userFullName: u?.fullName ?? c.userFullName,
      courseTitle: course?.title ?? c.courseTitle,
    };
  }

  const assessmentsRepo: AssessmentsRepository = {
    async listAssessmentsForCourse(tenantId, courseId) {
      return [...assessments.values()]
        .filter((a) => a.tenantId === tenantId && a.courseId === courseId)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .map(hydrateAssessment);
    },
    async listAssessmentsForTenant(tenantId) {
      return [...assessments.values()]
        .filter((a) => a.tenantId === tenantId)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map(hydrateAssessment);
    },
    async findAssessmentByIdForTenant(tenantId, assessmentId) {
      const a = assessments.get(assessmentId);
      if (!a || a.tenantId !== tenantId) return null;
      return hydrateAssessment(a);
    },
    async createAssessment(input) {
      const now = new Date();
      const record: AssessmentRecord = {
        id: randomUUID(),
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
        questions: [],
        createdAt: now,
        updatedAt: now,
      };
      assessments.set(record.id, record);

      if (input.questions && input.questions.length > 0) {
        input.questions.forEach((q, idx) => {
          const qRec: AssessmentQuestionRecord = {
            id: randomUUID(),
            tenantId: input.tenantId,
            assessmentId: record.id,
            questionType: q.questionType,
            prompt: q.prompt,
            options: [...q.options],
            correctAnswer: q.correctAnswer,
            points: q.points,
            position: idx,
            createdAt: now,
          };
          assessmentQuestions.set(qRec.id, qRec);
        });
      }
      return hydrateAssessment(record);
    },
    async updateAssessment(tenantId, assessmentId, patch) {
      const a = assessments.get(assessmentId);
      if (!a || a.tenantId !== tenantId) throw new NotFoundError("Assessment not found");
      if (patch.title !== undefined) a.title = patch.title;
      if (patch.description !== undefined) a.description = patch.description;
      if (patch.kind !== undefined) a.kind = patch.kind;
      if (patch.passScorePercent !== undefined) a.passScorePercent = patch.passScorePercent;
      if (patch.timeLimitMinutes !== undefined) a.timeLimitMinutes = patch.timeLimitMinutes;
      if (patch.maxAttempts !== undefined) a.maxAttempts = patch.maxAttempts;
      if (patch.isPublished !== undefined) a.isPublished = patch.isPublished;
      a.updatedAt = new Date();
      return hydrateAssessment(a);
    },
    async addQuestion(input) {
      const a = assessments.get(input.assessmentId);
      if (!a || a.tenantId !== input.tenantId) throw new NotFoundError("Assessment not found");
      const existing = [...assessmentQuestions.values()].filter(
        (q) => q.tenantId === input.tenantId && q.assessmentId === input.assessmentId,
      );
      const nextPos = existing.reduce((max, q) => Math.max(max, q.position), -1) + 1;
      const qRec: AssessmentQuestionRecord = {
        id: randomUUID(),
        tenantId: input.tenantId,
        assessmentId: input.assessmentId,
        questionType: input.questionType,
        prompt: input.prompt,
        options: [...input.options],
        correctAnswer: input.correctAnswer,
        points: input.points,
        position: nextPos,
        createdAt: new Date(),
      };
      assessmentQuestions.set(qRec.id, qRec);
      return { ...qRec, options: [...qRec.options] };
    },
    async deleteQuestion(tenantId, assessmentId, questionId) {
      const q = assessmentQuestions.get(questionId);
      if (!q || q.tenantId !== tenantId || q.assessmentId !== assessmentId) {
        throw new NotFoundError("Question not found");
      }
      assessmentQuestions.delete(questionId);
    },

    async createAttempt(input) {
      const a = assessments.get(input.assessmentId);
      const u = users.get(input.userId);
      const record: AssessmentAttemptRecord = {
        id: randomUUID(),
        tenantId: input.tenantId,
        assessmentId: input.assessmentId,
        assessmentTitle: a?.title ?? "",
        courseId: input.courseId,
        userId: input.userId,
        userEmail: u?.email ?? "",
        userFullName: u?.fullName ?? "",
        attemptNumber: input.attemptNumber,
        status: "IN_PROGRESS",
        answers: {},
        questionScores: {},
        earnedPoints: 0,
        totalPoints: input.totalPoints,
        scorePercent: 0,
        passed: false,
        feedback: null,
        gradedByUserId: null,
        startedAt: new Date(),
        expiresAt: input.expiresAt,
        submittedAt: null,
        gradedAt: null,
      };
      assessmentAttempts.set(record.id, record);
      return hydrateAttempt(record);
    },
    async findAttemptByIdForTenant(tenantId, attemptId) {
      const att = assessmentAttempts.get(attemptId);
      if (!att || att.tenantId !== tenantId) return null;
      return hydrateAttempt(att);
    },
    async listAttemptsForAssessment(tenantId, assessmentId, userId) {
      return [...assessmentAttempts.values()]
        .filter(
          (att) =>
            att.tenantId === tenantId &&
            att.assessmentId === assessmentId &&
            (!userId || att.userId === userId),
        )
        .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())
        .map(hydrateAttempt);
    },
    async listAttemptsForTenant(tenantId) {
      return [...assessmentAttempts.values()]
        .filter((att) => att.tenantId === tenantId)
        .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())
        .map(hydrateAttempt);
    },
    async updateAttempt(tenantId, attemptId, patch) {
      const att = assessmentAttempts.get(attemptId);
      if (!att || att.tenantId !== tenantId) throw new NotFoundError("Attempt not found");
      if (patch.status !== undefined) att.status = patch.status;
      if (patch.answers !== undefined) att.answers = { ...patch.answers };
      if (patch.questionScores !== undefined) att.questionScores = { ...patch.questionScores };
      if (patch.earnedPoints !== undefined) att.earnedPoints = patch.earnedPoints;
      if (patch.totalPoints !== undefined) att.totalPoints = patch.totalPoints;
      if (patch.scorePercent !== undefined) att.scorePercent = patch.scorePercent;
      if (patch.passed !== undefined) att.passed = patch.passed;
      if (patch.feedback !== undefined) att.feedback = patch.feedback;
      if (patch.gradedByUserId !== undefined) att.gradedByUserId = patch.gradedByUserId;
      if (patch.submittedAt !== undefined) att.submittedAt = patch.submittedAt;
      if (patch.gradedAt !== undefined) att.gradedAt = patch.gradedAt;
      return hydrateAttempt(att);
    },

    async issueCertificate(input) {
      const key = `${input.tenantId}:${input.userId}:${input.courseId}`;
      const existing = certificates.get(key);
      if (existing && existing.status === "ISSUED") {
        return hydrateCertificate(existing);
      }
      const t = tenants.get(input.tenantId);
      const u = users.get(input.userId);
      const c = courses.get(input.courseId);
      if (existing) {
        existing.status = "ISSUED";
        existing.entitlementId = input.entitlementId;
        existing.issuedAt = new Date();
        existing.revokedAt = null;
        existing.revokedReason = null;
        return hydrateCertificate(existing);
      }
      const created: CertificateRecord = {
        id: randomUUID(),
        tenantId: input.tenantId,
        tenantName: t?.name ?? "",
        userId: input.userId,
        userEmail: u?.email ?? "",
        userFullName: u?.fullName ?? "",
        courseId: input.courseId,
        courseTitle: c?.title ?? "",
        entitlementId: input.entitlementId,
        certificateCode: input.certificateCode,
        status: "ISSUED",
        issuedAt: new Date(),
        revokedAt: null,
        revokedReason: null,
      };
      certificates.set(key, created);
      return hydrateCertificate(created);
    },
    async findCertificateByCode(code) {
      for (const cert of certificates.values()) {
        if (cert.certificateCode.toUpperCase() === code.toUpperCase()) {
          return hydrateCertificate(cert);
        }
      }
      return null;
    },
    async listCertificatesForTenant(tenantId, userId) {
      return [...certificates.values()]
        .filter((c) => c.tenantId === tenantId && (!userId || c.userId === userId))
        .sort((a, b) => b.issuedAt.getTime() - a.issuedAt.getTime())
        .map(hydrateCertificate);
    },
  };

  const notificationsRepo: NotificationsRepository = {
    async create(input) {
      const rec: NotificationRecord = {
        id: randomUUID(),
        tenantId: input.tenantId,
        userId: input.userId,
        type: input.type,
        title: input.title,
        body: input.body,
        metadata: input.metadata ?? {},
        readAt: null,
        createdAt: new Date(),
      };
      notifications.set(rec.id, rec);
      return { ...rec };
    },
    async listForUser(tenantId, userId, limit = 50) {
      return [...notifications.values()]
        .filter((n) => n.tenantId === tenantId && n.userId === userId)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .slice(0, limit)
        .map((n) => ({ ...n }));
    },
    async markRead(tenantId, userId, notificationId) {
      const n = notifications.get(notificationId);
      if (!n || n.tenantId !== tenantId || n.userId !== userId) {
        throw new NotFoundError("Notification not found");
      }
      if (!n.readAt) n.readAt = new Date();
      return { ...n };
    },
    async markAllRead(tenantId, userId) {
      const now = new Date();
      let count = 0;
      for (const n of notifications.values()) {
        if (n.tenantId === tenantId && n.userId === userId && !n.readAt) {
          n.readAt = now;
          count += 1;
        }
      }
      return count;
    },
  };

  const consentRepo: ConsentRepository = {
    async record(input) {
      consents.push({ ...input, id: randomUUID(), createdAt: new Date() });
    },
  };

  const auditRepo: AuditRepository = {
    async append(input) {
      const entry: AuditLogRecord = {
        id: randomUUID(),
        tenantId: input.tenantId ?? null,
        actorUserId: input.actorUserId ?? null,
        action: input.action,
        resourceType: input.resourceType,
        resourceId: input.resourceId ?? null,
        metadata: input.metadata ?? {},
        ipAddress: input.ipAddress ?? null,
        createdAt: new Date(),
      };
      auditLogs.push(entry);
      return entry;
    },
    async listForTenant(tenantId, limit = 50) {
      return auditLogs
        .filter((a) => a.tenantId === tenantId)
        .slice(-limit)
        .reverse();
    },
    async listAll(limit = 50) {
      return auditLogs.slice(-limit).reverse();
    },
    async query(filter) {
      const page = filter.page ?? 1;
      const pageSize = filter.pageSize ?? 25;
      const action = filter.action?.toLowerCase();
      const search = filter.search?.toLowerCase();

      const matched = auditLogs
        .filter((entry) => {
          if (filter.tenantId !== undefined && entry.tenantId !== filter.tenantId) return false;
          if (action && !entry.action.toLowerCase().includes(action)) return false;
          if (filter.resourceType && entry.resourceType !== filter.resourceType) return false;
          if (filter.actorUserId && entry.actorUserId !== filter.actorUserId) return false;
          if (search) {
            const hay = [
              entry.action,
              entry.resourceType,
              entry.resourceId ?? "",
              entry.actorUserId ?? "",
              JSON.stringify(entry.metadata),
            ]
              .join(" ")
              .toLowerCase();
            if (!hay.includes(search)) return false;
          }
          return true;
        })
        .slice()
        .reverse();

      const totalItems = matched.length;
      const items = matched.slice((page - 1) * pageSize, page * pageSize);
      return { items, totalItems };
    },
  };

  return {
    users: userRepo,
    tenants: tenantRepo,
    courses: courseRepo,
    commercial: commercialRepo,
    learning: learningRepo,
    assessments: assessmentsRepo,
    notifications: notificationsRepo,
    consents: consentRepo,
    audit: auditRepo,
    checkHealth: async () => true,
  };
}
