import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  ERROR_CODES,
  PERMISSIONS,
  updateLessonProgressSchema,
  type CourseProgressSummaryView,
  type EnrolledCourseCardView,
  type EnrolmentStatus,
  type GuardianChildOverviewView,
  type GuardianRecentActivityView,
  type LearnerAttachmentView,
  type LearnerCourseDetailView,
  type LearnerDashboardView,
  type LearnerLessonView,
  type LearnerModuleView,
  type LessonProgressView,
  type PublishedCourseSummaryView,
  type SignedPlaybackView,
} from "@edu/types";
import { signMediaToken } from "../../core/crypto.js";
import type { AppEnv } from "../../core/env.js";
import { ok } from "../../core/envelope.js";
import { AppError, ForbiddenError, NotFoundError } from "../../core/errors.js";
import { requirePermission } from "../../core/rbac.js";
import { createR2DownloadUrl, createStreamSignedPlayback } from "../../integrations/cloudflare.js";
import type {
  CourseEnrolmentRecord,
  CourseLessonRecord,
  CourseModuleRecord,
  CourseRecord,
  LessonProgressRecord,
  PlatformStores,
} from "../../repositories/contracts.js";

function toProgressView(p: LessonProgressRecord): LessonProgressView {
  return {
    lessonId: p.lessonId,
    courseId: p.courseId,
    status: p.status,
    watchedSeconds: p.watchedSeconds,
    lastPositionSeconds: p.lastPositionSeconds,
    completionPercent: p.completionPercent,
    completedAt: p.completedAt ? p.completedAt.toISOString() : null,
    lastAccessedAt: p.lastAccessedAt.toISOString(),
  };
}

function selectBestEnrolment(
  enrolments: CourseEnrolmentRecord[],
  nowMs: number,
): CourseEnrolmentRecord | null {
  if (enrolments.length === 0) return null;
  const activeValid = enrolments
    .filter((e) => e.status === "ACTIVE" && e.expiresAt.getTime() > nowMs)
    .sort((a, b) => b.expiresAt.getTime() - a.expiresAt.getTime());
  if (activeValid[0]) return activeValid[0];

  return enrolments
    .slice()
    .sort((a, b) => b.expiresAt.getTime() - a.expiresAt.getTime())[0] ?? null;
}

function effectiveEnrolmentStatus(enr: CourseEnrolmentRecord, nowMs: number): EnrolmentStatus {
  if (enr.status === "ACTIVE" && enr.expiresAt.getTime() <= nowMs) {
    return "EXPIRED";
  }
  return enr.status;
}

function computeCourseSummary(
  courseId: string,
  orderedLessons: CourseLessonRecord[],
  progressRows: LessonProgressRecord[],
): CourseProgressSummaryView {
  const lessonIds = new Set(orderedLessons.map((l) => l.id));
  const relevantProgress = progressRows.filter((p) => lessonIds.has(p.lessonId));
  const completedLessons = relevantProgress.filter((p) => p.status === "COMPLETED").length;
  const totalLessons = orderedLessons.length;
  const completionPercent =
    totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 0;
  const totalWatchedSeconds = relevantProgress.reduce((sum, p) => sum + p.watchedSeconds, 0);
  const latest = relevantProgress
    .slice()
    .sort((a, b) => b.lastAccessedAt.getTime() - a.lastAccessedAt.getTime())[0];

  return {
    courseId,
    completedLessons,
    totalLessons,
    completionPercent,
    totalWatchedSeconds,
    lastLessonId: latest?.lessonId ?? null,
    lastAccessedAt: latest ? latest.lastAccessedAt.toISOString() : null,
  };
}

async function resolveLearnerCourseAccess(
  request: FastifyRequest,
  stores: PlatformStores,
  courseId: string,
): Promise<{
  course: CourseRecord;
  hasActiveAccess: boolean;
  accessSource: "ENROLMENT" | "STAFF" | "PREVIEW_ONLY";
  enrolmentStatus: EnrolmentStatus | null;
  enrolmentExpiresAt: Date | null;
}> {
  const tenantCtx = request.tenantCtx!;
  const userId = request.auth!.userId;
  const nowMs = Date.now();

  const course = await stores.courses.findByIdForTenant(tenantCtx.tenant.id, courseId);
  if (!course) {
    throw new NotFoundError("Course not found");
  }

  const isStaff =
    tenantCtx.permissions.has(PERMISSIONS.COURSES_READ_ALL) ||
    (await stores.courses.isUserAssignedToCourse(tenantCtx.tenant.id, course.id, userId));

  if (isStaff) {
    return {
      course,
      hasActiveAccess: true,
      accessSource: "STAFF",
      enrolmentStatus: null,
      enrolmentExpiresAt: null,
    };
  }

  const allUserEnrolments = await stores.commercial.listEnrolmentsForUser(
    tenantCtx.tenant.id,
    userId,
  );
  const bestEnr = selectBestEnrolment(
    allUserEnrolments.filter((e) => e.courseId === course.id),
    nowMs,
  );

  if (bestEnr) {
    const effStatus = effectiveEnrolmentStatus(bestEnr, nowMs);
    if (effStatus === "ACTIVE") {
      return {
        course,
        hasActiveAccess: true,
        accessSource: "ENROLMENT",
        enrolmentStatus: "ACTIVE",
        enrolmentExpiresAt: bestEnr.expiresAt,
      };
    }
    if (course.status !== "PUBLISHED") {
      throw new NotFoundError("Course not found");
    }
    return {
      course,
      hasActiveAccess: false,
      accessSource: "PREVIEW_ONLY",
      enrolmentStatus: effStatus,
      enrolmentExpiresAt: bestEnr.expiresAt,
    };
  }

  if (course.status !== "PUBLISHED") {
    throw new NotFoundError("Course not found");
  }

  return {
    course,
    hasActiveAccess: false,
    accessSource: "PREVIEW_ONLY",
    enrolmentStatus: null,
    enrolmentExpiresAt: null,
  };
}

async function buildEnrolledCourseCards(
  stores: PlatformStores,
  tenantId: string,
  userId: string,
  allEnrolments: CourseEnrolmentRecord[],
  allProgress: LessonProgressRecord[],
): Promise<{
  cards: EnrolledCourseCardView[];
  lessonTitleMap: Map<string, { courseTitle: string; lessonTitle: string }>;
}> {
  const nowMs = Date.now();
  const byCourse = new Map<string, CourseEnrolmentRecord[]>();
  for (const enr of allEnrolments) {
    const list = byCourse.get(enr.courseId) ?? [];
    list.push(enr);
    byCourse.set(enr.courseId, list);
  }

  const cards: EnrolledCourseCardView[] = [];
  const lessonTitleMap = new Map<string, { courseTitle: string; lessonTitle: string }>();

  for (const [courseId, list] of byCourse.entries()) {
    const best = selectBestEnrolment(list, nowMs);
    if (!best) continue;
    const course = await stores.courses.findByIdForTenant(tenantId, courseId);
    if (!course) continue;

    const [modules, lessons] = await Promise.all([
      stores.courses.listModulesForCourse(tenantId, courseId),
      stores.courses.listLessonsForCourse(tenantId, courseId),
    ]);
    const publishedModIds = new Set(modules.filter((m) => m.isPublished).map((m) => m.id));
    const modOrder = new Map(modules.map((m, idx) => [m.id, idx]));

    const orderedLessons = lessons
      .filter((l) => publishedModIds.has(l.moduleId))
      .sort(
        (a, b) =>
          (modOrder.get(a.moduleId) ?? 0) - (modOrder.get(b.moduleId) ?? 0) ||
          a.position - b.position,
      );

    for (const l of orderedLessons) {
      lessonTitleMap.set(l.id, { courseTitle: course.title, lessonTitle: l.title });
    }

    const courseProgress = allProgress.filter((p) => p.courseId === courseId);
    const summary = computeCourseSummary(courseId, orderedLessons, courseProgress);
    const completedIds = new Set(
      courseProgress.filter((p) => p.status === "COMPLETED").map((p) => p.lessonId),
    );
    const nextLesson = orderedLessons.find((l) => !completedIds.has(l.id)) ?? orderedLessons[0] ?? null;

    cards.push({
      courseId: course.id,
      courseTitle: course.title,
      courseSlug: course.slug,
      category: course.category,
      level: course.level,
      thumbnailUrl: course.thumbnailUrl,
      enrolmentStatus: effectiveEnrolmentStatus(best, nowMs),
      expiresAt: best.expiresAt.toISOString(),
      completedLessons: summary.completedLessons,
      totalLessons: summary.totalLessons,
      completionPercent: summary.completionPercent,
      nextLessonId: nextLesson?.id ?? null,
      nextLessonTitle: nextLesson?.title ?? null,
      lastAccessedAt: summary.lastAccessedAt,
    });
  }

  cards.sort((a, b) => {
    if (a.enrolmentStatus === "ACTIVE" && b.enrolmentStatus !== "ACTIVE") return -1;
    if (b.enrolmentStatus === "ACTIVE" && a.enrolmentStatus !== "ACTIVE") return 1;
    return (b.lastAccessedAt ?? "").localeCompare(a.lastAccessedAt ?? "");
  });

  return { cards, lessonTitleMap };
}

export function registerLearningRoutes(
  app: FastifyInstance,
  stores: PlatformStores,
  resolveTenant: (req: never) => Promise<void>,
  env: AppEnv,
) {
  // --- Student Learning Dashboard ---

  app.get(
    "/learning/dashboard",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.TENANT_READ)] },
    async (request, reply) => {
      const tenantId = request.tenantCtx!.tenant.id;
      const userId = request.auth!.userId;

      const [enrolments, progress, publishedCourses] = await Promise.all([
        stores.commercial.listEnrolmentsForUser(tenantId, userId),
        stores.learning.listProgressForUser(tenantId, userId),
        stores.courses.listAllForTenant(tenantId, { status: "PUBLISHED" }),
      ]);

      const { cards } = await buildEnrolledCourseCards(
        stores,
        tenantId,
        userId,
        enrolments,
        progress,
      );

      const activeCourseIds = new Set(
        cards.filter((c) => c.enrolmentStatus === "ACTIVE").map((c) => c.courseId),
      );

      const publishedCatalog: PublishedCourseSummaryView[] = [];
      for (const course of publishedCourses) {
        const lessons = await stores.courses.listLessonsForCourse(tenantId, course.id);
        publishedCatalog.push({
          id: course.id,
          title: course.title,
          slug: course.slug,
          description: course.description,
          category: course.category,
          level: course.level,
          thumbnailUrl: course.thumbnailUrl,
          moduleCount: course.moduleCount ?? 0,
          lessonCount: course.lessonCount ?? lessons.length,
          hasFreePreview: lessons.some((l) => l.isFreePreview),
          isEnrolled: activeCourseIds.has(course.id),
        });
      }

      const totalWatchedSeconds = progress.reduce((sum, p) => sum + p.watchedSeconds, 0);
      const dashboard: LearnerDashboardView = {
        summary: {
          activeEnrolments: activeCourseIds.size,
          completedCourses: cards.filter(
            (c) => c.totalLessons > 0 && c.completedLessons >= c.totalLessons,
          ).length,
          totalLessonsCompleted: progress.filter((p) => p.status === "COMPLETED").length,
          totalWatchMinutes: Math.round(totalWatchedSeconds / 60),
        },
        enrolledCourses: cards,
        publishedCatalog,
      };

      return reply.send(ok(dashboard));
    },
  );

  // --- Learner Course Outline & Gated Lesson Tree ---

  app.get(
    "/learning/courses/:courseId",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.TENANT_READ)] },
    async (request, reply) => {
      const tenantId = request.tenantCtx!.tenant.id;
      const userId = request.auth!.userId;
      const params = z.object({ courseId: z.string().uuid() }).parse(request.params);

      const access = await resolveLearnerCourseAccess(request, stores, params.courseId);
      const [allModules, allLessons, allAttachments, progressRows] = await Promise.all([
        stores.courses.listModulesForCourse(tenantId, access.course.id),
        stores.courses.listLessonsForCourse(tenantId, access.course.id),
        stores.courses.listAttachmentsForCourse(tenantId, access.course.id),
        stores.learning.listProgressForUserInCourse(tenantId, userId, access.course.id),
      ]);

      const visibleModules: CourseModuleRecord[] =
        access.accessSource === "STAFF"
          ? allModules
          : allModules.filter((m) => m.isPublished);
      const visibleModIds = new Set(visibleModules.map((m) => m.id));
      const visibleLessons = allLessons.filter((l) => visibleModIds.has(l.moduleId));

      const attachmentCounts = new Map<string, number>();
      for (const att of allAttachments) {
        attachmentCounts.set(att.lessonId, (attachmentCounts.get(att.lessonId) ?? 0) + 1);
      }

      const progressByLesson = new Map<string, LessonProgressRecord>();
      for (const p of progressRows) {
        progressByLesson.set(p.lessonId, p);
      }

      const lessonsByModule = new Map<string, LearnerLessonView[]>();
      for (const l of visibleLessons) {
        const locked = !access.hasActiveAccess && !l.isFreePreview;
        const prog = !locked ? progressByLesson.get(l.id) : undefined;
        const view: LearnerLessonView = {
          id: l.id,
          moduleId: l.moduleId,
          title: l.title,
          contentType: l.contentType,
          summary: l.summary,
          durationMinutes: l.durationMinutes,
          isFreePreview: l.isFreePreview,
          position: l.position,
          locked,
          bodyMarkdown: locked ? null : l.bodyMarkdown,
          videoProvider: locked ? null : l.videoProvider,
          hasVideo: Boolean(l.streamVideoUid || l.videoPlaybackUrl),
          attachmentCount: attachmentCounts.get(l.id) ?? 0,
          progress: prog ? toProgressView(prog) : null,
        };
        const list = lessonsByModule.get(l.moduleId) ?? [];
        list.push(view);
        lessonsByModule.set(l.moduleId, list);
      }

      const moduleViews: LearnerModuleView[] = visibleModules.map((m) => ({
        id: m.id,
        title: m.title,
        description: m.description,
        position: m.position,
        lessons: lessonsByModule.get(m.id) ?? [],
      }));

      const detail: LearnerCourseDetailView = {
        course: {
          id: access.course.id,
          title: access.course.title,
          slug: access.course.slug,
          description: access.course.description,
          category: access.course.category,
          level: access.course.level,
          thumbnailUrl: access.course.thumbnailUrl,
          estimatedDurationMinutes: access.course.estimatedDurationMinutes,
        },
        hasActiveAccess: access.hasActiveAccess,
        accessSource: access.accessSource,
        enrolmentStatus: access.enrolmentStatus,
        enrolmentExpiresAt: access.enrolmentExpiresAt
          ? access.enrolmentExpiresAt.toISOString()
          : null,
        progress: computeCourseSummary(access.course.id, visibleLessons, progressRows),
        modules: moduleViews,
      };

      return reply.send(ok(detail));
    },
  );

  // --- Signed Cloudflare Stream Playback & R2 Attachment Access ---

  app.post(
    "/learning/courses/:courseId/lessons/:lessonId/playback",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.TENANT_READ)] },
    async (request, reply) => {
      const tenantId = request.tenantCtx!.tenant.id;
      const userId = request.auth!.userId;
      const params = z
        .object({ courseId: z.string().uuid(), lessonId: z.string().uuid() })
        .parse(request.params);

      const access = await resolveLearnerCourseAccess(request, stores, params.courseId);
      const lesson = await stores.courses.findLessonByIdForCourse(
        tenantId,
        access.course.id,
        params.lessonId,
      );
      if (!lesson) {
        throw new NotFoundError("Lesson not found");
      }

      if (access.accessSource !== "STAFF") {
        const mod = await stores.courses.findModuleByIdForCourse(
          tenantId,
          access.course.id,
          lesson.moduleId,
        );
        if (!mod || !mod.isPublished) {
          throw new NotFoundError("Lesson not found");
        }
      }

      if (!access.hasActiveAccess && !lesson.isFreePreview) {
        throw new AppError(
          403,
          ERROR_CODES.ENTITLEMENT_REQUIRED,
          "An active package entitlement is required to view this lesson",
        );
      }

      const ttlSeconds = 15 * 60;
      let playbackUrl: string | null = null;
      let signedToken: string | null = null;
      let expiresAt = new Date(Date.now() + ttlSeconds * 1000);

      if (lesson.videoProvider === "CLOUDFLARE_STREAM" && lesson.streamVideoUid) {
        const signed = signMediaToken(
          {
            tenantId,
            userId,
            courseId: access.course.id,
            lessonId: lesson.id,
            resourceKey: lesson.streamVideoUid,
          },
          env.MEDIA_SIGNING_SECRET,
          ttlSeconds,
        );
        const streamPlayback = await createStreamSignedPlayback(
          env,
          lesson.streamVideoUid,
          signed.token,
          ttlSeconds,
        );
        signedToken = streamPlayback.token;
        expiresAt = signed.expiresAt;
        playbackUrl = streamPlayback.playbackUrl;
      } else if (lesson.videoPlaybackUrl) {
        playbackUrl = lesson.videoPlaybackUrl;
      }

      const allAttachments = await stores.courses.listAttachmentsForCourse(tenantId, access.course.id);
      const attachments: LearnerAttachmentView[] = allAttachments
        .filter((a) => a.lessonId === lesson.id)
        .map((a) => {
          const attSig = signMediaToken(
            {
              tenantId,
              userId,
              courseId: access.course.id,
              lessonId: lesson.id,
              resourceKey: a.storageKey,
            },
            env.MEDIA_SIGNING_SECRET,
            ttlSeconds,
          );
          return {
            id: a.id,
            title: a.title,
            fileName: a.fileName,
            mimeType: a.mimeType,
            sizeBytes: a.sizeBytes,
            downloadUrl:
              a.publicUrl ??
              createR2DownloadUrl(env, a.storageKey, attSig.token, ttlSeconds),
            expiresAt: attSig.expiresAt.toISOString(),
          };
        });

      await stores.audit.append({
        tenantId,
        actorUserId: userId,
        action: "learning.playback_issued",
        resourceType: "course_lesson",
        resourceId: lesson.id,
        metadata: {
          courseId: access.course.id,
          accessSource: access.accessSource,
          isFreePreview: lesson.isFreePreview,
          hasSignedVideo: Boolean(signedToken),
        },
        ipAddress: request.ip,
      });

      const view: SignedPlaybackView = {
        lessonId: lesson.id,
        courseId: access.course.id,
        title: lesson.title,
        contentType: lesson.contentType,
        isFreePreview: lesson.isFreePreview,
        bodyMarkdown: lesson.bodyMarkdown,
        videoProvider: lesson.videoProvider,
        playbackUrl,
        signedToken,
        expiresAt: expiresAt.toISOString(),
        watermarkedFor: request.auth!.email,
        attachments,
      };

      return reply.send(ok(view));
    },
  );

  // --- Lesson Progress Update (Allowed during SOFT_FROZEN for paid learners) ---

  app.put(
    "/learning/courses/:courseId/lessons/:lessonId/progress",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.TENANT_READ)] },
    async (request, reply) => {
      const tenantId = request.tenantCtx!.tenant.id;
      const userId = request.auth!.userId;
      const params = z
        .object({ courseId: z.string().uuid(), lessonId: z.string().uuid() })
        .parse(request.params);
      const input = updateLessonProgressSchema.parse(request.body ?? {});

      const access = await resolveLearnerCourseAccess(request, stores, params.courseId);
      if (!access.hasActiveAccess) {
        throw new AppError(
          403,
          ERROR_CODES.ENTITLEMENT_REQUIRED,
          "An active course enrolment is required to track progress",
        );
      }

      const lesson = await stores.courses.findLessonByIdForCourse(
        tenantId,
        access.course.id,
        params.lessonId,
      );
      if (!lesson) {
        throw new NotFoundError("Lesson not found");
      }

      const saved = await stores.learning.upsertLessonProgress({
        tenantId,
        userId,
        courseId: access.course.id,
        lessonId: lesson.id,
        status: input.status,
        watchedSeconds: input.watchedSeconds,
        lastPositionSeconds: input.lastPositionSeconds,
        completionPercent: input.completionPercent,
        completed: input.completed,
      });

      const [modules, lessons, progressRows] = await Promise.all([
        stores.courses.listModulesForCourse(tenantId, access.course.id),
        stores.courses.listLessonsForCourse(tenantId, access.course.id),
        stores.learning.listProgressForUserInCourse(tenantId, userId, access.course.id),
      ]);
      const publishedModIds = new Set(modules.filter((m) => m.isPublished).map((m) => m.id));
      const visibleLessons =
        access.accessSource === "STAFF"
          ? lessons
          : lessons.filter((l) => publishedModIds.has(l.moduleId));

      return reply.send(
        ok({
          progress: toProgressView(saved),
          courseSummary: computeCourseSummary(access.course.id, visibleLessons, progressRows),
        }),
      );
    },
  );

  // --- Parent / Guardian Oversight (Strictly Linked Children Only) ---

  app.get(
    "/learning/guardian/children/:childUserId/overview",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.GUARDIAN_CHILD_VIEW)] },
    async (request, reply) => {
      const tenantId = request.tenantCtx!.tenant.id;
      const guardianId = request.auth!.userId;
      const params = z.object({ childUserId: z.string().uuid() }).parse(request.params);

      const linkedChildren = await stores.tenants.listLinkedChildren(tenantId, guardianId);
      const match = linkedChildren.find((c) => c.childUserId === params.childUserId);
      if (!match) {
        await stores.audit.append({
          tenantId,
          actorUserId: guardianId,
          action: "security.guardian_unlinked_access_blocked",
          resourceType: "guardian_link",
          resourceId: params.childUserId,
          metadata: { attemptedChildUserId: params.childUserId },
          ipAddress: request.ip,
        });
        throw new ForbiddenError("You do not have an active guardian link for this learner");
      }

      const [entitlements, enrolments, progress] = await Promise.all([
        stores.commercial.listEntitlementsForTenant(tenantId, { userId: match.childUserId }),
        stores.commercial.listEnrolmentsForUser(tenantId, match.childUserId),
        stores.learning.listProgressForUser(tenantId, match.childUserId),
      ]);

      const { cards, lessonTitleMap } = await buildEnrolledCourseCards(
        stores,
        tenantId,
        match.childUserId,
        enrolments,
        progress,
      );

      const nowMs = Date.now();
      const activeEntitlements = entitlements.filter(
        (e) => e.status === "ACTIVE" && e.expiresAt.getTime() > nowMs,
      ).length;
      const totalWatchedSeconds = progress.reduce((sum, p) => sum + p.watchedSeconds, 0);

      const recentActivity: GuardianRecentActivityView[] = progress.slice(0, 15).map((p) => {
        const meta = lessonTitleMap.get(p.lessonId);
        return {
          courseId: p.courseId,
          courseTitle: meta?.courseTitle ?? "Course",
          lessonId: p.lessonId,
          lessonTitle: meta?.lessonTitle ?? "Lesson",
          status: p.status,
          completionPercent: p.completionPercent,
          lastAccessedAt: p.lastAccessedAt.toISOString(),
        };
      });

      const overview: GuardianChildOverviewView = {
        child: {
          userId: match.childUserId,
          email: match.email,
          fullName: match.fullName,
          relationship: match.relationship,
        },
        summary: {
          activeEntitlements,
          activeCourses: cards.filter((c) => c.enrolmentStatus === "ACTIVE").length,
          completedCourses: cards.filter(
            (c) => c.totalLessons > 0 && c.completedLessons >= c.totalLessons,
          ).length,
          totalLessonsCompleted: progress.filter((p) => p.status === "COMPLETED").length,
          totalWatchMinutes: Math.round(totalWatchedSeconds / 60),
        },
        entitlements: entitlements.map((e) => ({
          id: e.id,
          packageName: e.packageName,
          status: e.status,
          startsAt: e.startsAt.toISOString(),
          expiresAt: e.expiresAt.toISOString(),
        })),
        courses: cards,
        recentActivity,
      };

      return reply.send(ok(overview));
    },
  );
}
