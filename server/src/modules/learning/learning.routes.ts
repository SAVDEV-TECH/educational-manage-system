import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  ERROR_CODES,
  PERMISSIONS,
  updateLessonProgressSchema,
  type CourseProgressSummaryView,
  type EnrolledCourseCardView,
  type EnrolmentStatus,
  type GuardianActivityTimelineItemView,
  type GuardianAssessmentPerformanceView,
  type GuardianCertificateView,
  type GuardianChildOverviewView,
  type GuardianPaymentSummaryView,
  type GuardianPerformanceBand,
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
import type { EmailService } from "../../integrations/email.js";
import { notifyLinkedGuardians } from "../notifications/guardian-alerts.js";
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
  emailService?: EmailService,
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

      const [modulesBefore, lessonsBefore, progressBefore] = await Promise.all([
        stores.courses.listModulesForCourse(tenantId, access.course.id),
        stores.courses.listLessonsForCourse(tenantId, access.course.id),
        stores.learning.listProgressForUserInCourse(tenantId, userId, access.course.id),
      ]);
      const publishedModIdsBefore = new Set(
        modulesBefore.filter((m) => m.isPublished).map((m) => m.id),
      );
      const visibleLessonsBefore =
        access.accessSource === "STAFF"
          ? lessonsBefore
          : lessonsBefore.filter((l) => publishedModIdsBefore.has(l.moduleId));
      const summaryBefore = computeCourseSummary(
        access.course.id,
        visibleLessonsBefore,
        progressBefore,
      );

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

      const progressRows = await stores.learning.listProgressForUserInCourse(
        tenantId,
        userId,
        access.course.id,
      );
      const courseSummary = computeCourseSummary(
        access.course.id,
        visibleLessonsBefore,
        progressRows,
      );

      if (
        courseSummary.totalLessons > 0 &&
        courseSummary.completionPercent === 100 &&
        summaryBefore.completionPercent < 100
      ) {
        const tenant = request.tenantCtx!.tenant;
        await notifyLinkedGuardians(stores, emailService, env, {
          tenantId,
          tenantName: tenant.name,
          tenantSlug: tenant.slug,
          childUserId: userId,
          childFullName: request.auth!.fullName,
          type: "SYSTEM",
          title: `Course Completed: ${access.course.title}`,
          body: `${request.auth!.fullName} completed all ${courseSummary.totalLessons} lesson(s) in "${access.course.title}".`,
          metadata: { courseId: access.course.id, courseTitle: access.course.title, milestone: "COURSE_COMPLETED" },
        });
      }

      return reply.send(
        ok({
          progress: toProgressView(saved),
          courseSummary,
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

      const [
        entitlements,
        enrolments,
        progress,
        allCourses,
        allAssessments,
        allAttempts,
        certificates,
        payments,
      ] = await Promise.all([
        stores.commercial.listEntitlementsForTenant(tenantId, { userId: match.childUserId }),
        stores.commercial.listEnrolmentsForUser(tenantId, match.childUserId),
        stores.learning.listProgressForUser(tenantId, match.childUserId),
        stores.courses.listAllForTenant(tenantId),
        stores.assessments.listAssessmentsForTenant(tenantId),
        stores.assessments.listAttemptsForTenant(tenantId),
        stores.assessments.listCertificatesForTenant(tenantId, match.childUserId),
        stores.commercial.listPaymentsForTenant(tenantId, { studentUserId: match.childUserId }),
      ]);

      const { cards, lessonTitleMap } = await buildEnrolledCourseCards(
        stores,
        tenantId,
        match.childUserId,
        enrolments,
        progress,
      );

      const courseTitleById = new Map<string, string>();
      for (const c of allCourses) {
        courseTitleById.set(c.id, c.title);
      }
      for (const enr of enrolments) {
        if (!courseTitleById.has(enr.courseId)) {
          courseTitleById.set(enr.courseId, enr.courseTitle);
        }
      }

      const assessmentById = new Map(allAssessments.map((a) => [a.id, a]));
      const childAttempts = allAttempts
        .filter((a) => a.userId === match.childUserId)
        .sort((a, b) => {
          const aTime = (a.gradedAt ?? a.submittedAt ?? a.startedAt).getTime();
          const bTime = (b.gradedAt ?? b.submittedAt ?? b.startedAt).getTime();
          return bTime - aTime;
        });

      const assessmentViews: GuardianAssessmentPerformanceView[] = childAttempts.map((att) => {
        const meta = assessmentById.get(att.assessmentId);
        return {
          attemptId: att.id,
          assessmentId: att.assessmentId,
          assessmentTitle: att.assessmentTitle || meta?.title || "Assessment",
          kind: meta?.kind ?? "QUIZ",
          courseId: att.courseId,
          courseTitle: courseTitleById.get(att.courseId) ?? "Course",
          attemptNumber: att.attemptNumber,
          status: att.status,
          earnedPoints: att.earnedPoints,
          totalPoints: att.totalPoints,
          scorePercent: att.scorePercent,
          passScorePercent: meta?.passScorePercent ?? 70,
          passed: att.passed,
          feedback: att.feedback,
          startedAt: att.startedAt.toISOString(),
          submittedAt: att.submittedAt ? att.submittedAt.toISOString() : null,
          gradedAt: att.gradedAt ? att.gradedAt.toISOString() : null,
        };
      });

      const gradedAttempts = assessmentViews.filter((a) => a.status === "GRADED");
      const passedAttempts = gradedAttempts.filter((a) => a.passed).length;
      const pendingGradingCount = assessmentViews.filter(
        (a) => a.status === "SUBMITTED_PENDING_GRADE",
      ).length;
      const averageScorePercent =
        gradedAttempts.length > 0
          ? Math.round(
              gradedAttempts.reduce((sum, a) => sum + a.scorePercent, 0) / gradedAttempts.length,
            )
          : null;
      const highestScorePercent =
        gradedAttempts.length > 0
          ? Math.max(...gradedAttempts.map((a) => a.scorePercent))
          : null;
      const lowestScorePercent =
        gradedAttempts.length > 0
          ? Math.min(...gradedAttempts.map((a) => a.scorePercent))
          : null;
      const passRatePercent =
        gradedAttempts.length > 0
          ? Math.round((passedAttempts / gradedAttempts.length) * 100)
          : null;

      let performanceBand: GuardianPerformanceBand = "NO_DATA";
      if (averageScorePercent !== null) {
        if (averageScorePercent >= 80) {
          performanceBand = "EXCELLENT";
        } else if (averageScorePercent >= 60) {
          performanceBand = "GOOD";
        } else {
          performanceBand = "NEEDS_ATTENTION";
        }
      }

      const certificateViews: GuardianCertificateView[] = certificates
        .slice()
        .sort((a, b) => b.issuedAt.getTime() - a.issuedAt.getTime())
        .map((c) => ({
          id: c.id,
          courseId: c.courseId,
          courseTitle: c.courseTitle,
          certificateCode: c.certificateCode,
          status: c.status,
          issuedAt: c.issuedAt.toISOString(),
          revokedAt: c.revokedAt ? c.revokedAt.toISOString() : null,
          revokedReason: c.revokedReason,
        }));
      const certificatesEarned = certificateViews.filter((c) => c.status === "ISSUED").length;

      const paymentViews: GuardianPaymentSummaryView[] = payments
        .slice()
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map((p) => ({
          id: p.id,
          packageName: p.packageName,
          method: p.method,
          status: p.status,
          amountKobo: p.amountKobo,
          currency: p.currency,
          reference: p.reference,
          createdAt: p.createdAt.toISOString(),
          approvedAt: p.approvedAt ? p.approvedAt.toISOString() : null,
          refundedAt: p.refundedAt ? p.refundedAt.toISOString() : null,
        }));

      const nowMs = Date.now();
      const activeEntitlements = entitlements.filter(
        (e) => e.status === "ACTIVE" && e.expiresAt.getTime() > nowMs,
      ).length;
      const totalWatchedSeconds = progress.reduce((sum, p) => sum + p.watchedSeconds, 0);

      const sortedProgress = progress
        .slice()
        .sort((a, b) => b.lastAccessedAt.getTime() - a.lastAccessedAt.getTime());

      const recentActivity: GuardianRecentActivityView[] = sortedProgress.slice(0, 15).map((p) => {
        const meta = lessonTitleMap.get(p.lessonId);
        return {
          courseId: p.courseId,
          courseTitle: meta?.courseTitle ?? courseTitleById.get(p.courseId) ?? "Course",
          lessonId: p.lessonId,
          lessonTitle: meta?.lessonTitle ?? "Lesson",
          status: p.status,
          completionPercent: p.completionPercent,
          watchedMinutes: Math.round(p.watchedSeconds / 60),
          completedAt: p.completedAt ? p.completedAt.toISOString() : null,
          lastAccessedAt: p.lastAccessedAt.toISOString(),
        };
      });

      const timelineItems: GuardianActivityTimelineItemView[] = [];
      for (const act of recentActivity) {
        timelineItems.push({
          id: `lesson-${act.lessonId}-${act.lastAccessedAt}`,
          category: "LESSON",
          title: act.status === "COMPLETED" ? `Completed: ${act.lessonTitle}` : `Studied: ${act.lessonTitle}`,
          subtitle: `${act.courseTitle} · ${act.completionPercent}% complete${
            act.watchedMinutes > 0 ? ` · ${act.watchedMinutes} min watched` : ""
          }`,
          badge: act.status === "COMPLETED" ? "COMPLETED" : `${act.completionPercent}%`,
          tone: act.status === "COMPLETED" ? "success" : "brand",
          occurredAt: act.completedAt ?? act.lastAccessedAt,
        });
      }
      for (const att of assessmentViews.slice(0, 15)) {
        const occurredAt = att.gradedAt ?? att.submittedAt ?? att.startedAt;
        if (att.status === "GRADED") {
          timelineItems.push({
            id: `attempt-${att.attemptId}`,
            category: "ASSESSMENT",
            title: `${att.assessmentTitle} (Attempt #${att.attemptNumber})`,
            subtitle: `${att.courseTitle} · Scored ${att.scorePercent}% (${att.earnedPoints}/${att.totalPoints} pts)${
              att.feedback ? ` · Feedback: "${att.feedback}"` : ""
            }`,
            badge: att.passed ? `PASSED ${att.scorePercent}%` : `FAILED ${att.scorePercent}%`,
            tone: att.passed ? "success" : "danger",
            occurredAt,
          });
        } else if (att.status === "SUBMITTED_PENDING_GRADE") {
          timelineItems.push({
            id: `attempt-${att.attemptId}`,
            category: "ASSESSMENT",
            title: `Submitted ${att.assessmentTitle} (Attempt #${att.attemptNumber})`,
            subtitle: `${att.courseTitle} · Awaiting teacher review`,
            badge: "PENDING GRADE",
            tone: "warning",
            occurredAt,
          });
        } else {
          timelineItems.push({
            id: `attempt-${att.attemptId}`,
            category: "ASSESSMENT",
            title: `Started ${att.assessmentTitle} (Attempt #${att.attemptNumber})`,
            subtitle: `${att.courseTitle} · Currently in progress`,
            badge: "IN PROGRESS",
            tone: "brand",
            occurredAt,
          });
        }
      }
      for (const cert of certificateViews.slice(0, 10)) {
        timelineItems.push({
          id: `cert-${cert.id}`,
          category: "CERTIFICATE",
          title:
            cert.status === "ISSUED"
              ? `Certificate Earned: ${cert.courseTitle}`
              : `Certificate Revoked: ${cert.courseTitle}`,
          subtitle: `Code ${cert.certificateCode}${cert.revokedReason ? ` · ${cert.revokedReason}` : ""}`,
          badge: cert.status,
          tone: cert.status === "ISSUED" ? "success" : "danger",
          occurredAt: cert.revokedAt ?? cert.issuedAt,
        });
      }
      for (const pay of paymentViews.slice(0, 10)) {
        const naira = `₦${(pay.amountKobo / 100).toLocaleString("en-NG")}`;
        timelineItems.push({
          id: `pay-${pay.id}`,
          category: "PAYMENT",
          title: `Package Payment: ${pay.packageName}`,
          subtitle: `${naira} · ${pay.method.replaceAll("_", " ")} · Ref ${pay.reference}`,
          badge: pay.status,
          tone:
            pay.status === "SUCCEEDED"
              ? "success"
              : pay.status === "REFUNDED" || pay.status === "CHARGEBACK" || pay.status === "FAILED"
                ? "danger"
                : "warning",
          occurredAt: pay.refundedAt ?? pay.approvedAt ?? pay.createdAt,
        });
      }

      timelineItems.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));

      const activityDates: number[] = [];
      if (sortedProgress[0]) activityDates.push(sortedProgress[0].lastAccessedAt.getTime());
      if (childAttempts[0]) {
        activityDates.push(
          (childAttempts[0].gradedAt ?? childAttempts[0].submittedAt ?? childAttempts[0].startedAt).getTime(),
        );
      }
      const lastActiveAt =
        activityDates.length > 0 ? new Date(Math.max(...activityDates)).toISOString() : null;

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
          averageScorePercent,
          passRatePercent,
          certificatesEarned,
          lastActiveAt,
        },
        performance: {
          averageScorePercent,
          highestScorePercent,
          lowestScorePercent,
          totalAttempts: assessmentViews.length,
          gradedAttempts: gradedAttempts.length,
          passedAttempts,
          pendingGradingCount,
          passRatePercent,
          certificatesEarned,
          performanceBand,
        },
        entitlements: entitlements.map((e) => ({
          id: e.id,
          packageName: e.packageName,
          status: e.status,
          startsAt: e.startsAt.toISOString(),
          expiresAt: e.expiresAt.toISOString(),
        })),
        courses: cards,
        assessments: assessmentViews,
        certificates: certificateViews,
        payments: paymentViews,
        recentActivity,
        activityTimeline: timelineItems.slice(0, 30),
      };

      return reply.send(ok(overview));
    },
  );
}
