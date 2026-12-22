import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  assignCourseStaffSchema,
  courseListQuerySchema,
  createAttachmentSchema,
  createCourseSchema,
  createLessonSchema,
  createMediaUploadIntentSchema,
  createModuleSchema,
  MAX_ATTACHMENT_SIZE_BYTES,
  PERMISSIONS,
  reorderLessonsSchema,
  reorderModulesSchema,
  updateCourseSchema,
  updateCourseStatusSchema,
  updateLessonSchema,
  updateModuleSchema,
  type CourseAssignmentDetailView,
  type CourseCurriculumView,
  type CourseLessonView,
  type CourseModuleView,
  type CourseStatus,
  type CourseView,
  type LessonAttachmentView,
  type MediaUploadIntentView,
} from "@edu/types";
import type { AppEnv } from "../../core/env.js";
import { ok } from "../../core/envelope.js";
import { ForbiddenError, NotFoundError, ValidationError } from "../../core/errors.js";
import { requireAnyPermission, requirePermission } from "../../core/rbac.js";
import { requireTenantWritable } from "../../core/tenant-context.js";
import { createR2UploadUrl, createStreamDirectUpload } from "../../integrations/cloudflare.js";
import type {
  CourseAssignmentDetailRecord,
  CourseLessonRecord,
  CourseModuleRecord,
  CourseRecord,
  LessonAttachmentRecord,
  PlatformStores,
} from "../../repositories/contracts.js";

const ALLOWED_STATUS_TRANSITIONS: Record<CourseStatus, readonly CourseStatus[]> = {
  DRAFT: ["PUBLISHED", "SCHEDULED", "ARCHIVED"],
  SCHEDULED: ["PUBLISHED", "DRAFT", "ARCHIVED"],
  PUBLISHED: ["ARCHIVED", "WITHDRAWN", "DRAFT"],
  ARCHIVED: ["PUBLISHED", "DRAFT", "WITHDRAWN"],
  WITHDRAWN: ["DRAFT"],
};

function toCourseView(c: CourseRecord): CourseView {
  return {
    id: c.id,
    tenantId: c.tenantId,
    title: c.title,
    slug: c.slug,
    description: c.description,
    category: c.category,
    level: c.level,
    thumbnailUrl: c.thumbnailUrl,
    estimatedDurationMinutes: c.estimatedDurationMinutes,
    status: c.status,
    publishedAt: c.publishedAt ? c.publishedAt.toISOString() : null,
    scheduledPublishAt: c.scheduledPublishAt ? c.scheduledPublishAt.toISOString() : null,
    moduleCount: c.moduleCount ?? 0,
    lessonCount: c.lessonCount ?? 0,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

function toAssignmentDetailView(a: CourseAssignmentDetailRecord): CourseAssignmentDetailView {
  return {
    id: a.id,
    courseId: a.courseId,
    userId: a.userId,
    email: a.email,
    fullName: a.fullName,
    assignmentRole: a.assignmentRole,
    assignedByUserId: a.assignedByUserId,
    createdAt: a.createdAt.toISOString(),
  };
}

function toAttachmentView(a: LessonAttachmentRecord): LessonAttachmentView {
  return {
    id: a.id,
    lessonId: a.lessonId,
    title: a.title,
    fileName: a.fileName,
    mimeType: a.mimeType,
    sizeBytes: a.sizeBytes,
    storageProvider: a.storageProvider,
    storageKey: a.storageKey,
    publicUrl: a.publicUrl,
    uploadedByUserId: a.uploadedByUserId,
    createdAt: a.createdAt.toISOString(),
  };
}

function toLessonView(
  l: CourseLessonRecord,
  attachments: LessonAttachmentRecord[],
): CourseLessonView {
  return {
    id: l.id,
    courseId: l.courseId,
    moduleId: l.moduleId,
    title: l.title,
    contentType: l.contentType,
    summary: l.summary,
    bodyMarkdown: l.bodyMarkdown,
    durationMinutes: l.durationMinutes,
    isFreePreview: l.isFreePreview,
    position: l.position,
    videoProvider: l.videoProvider,
    streamVideoUid: l.streamVideoUid,
    videoPlaybackUrl: l.videoPlaybackUrl,
    attachments: attachments.map(toAttachmentView),
    createdAt: l.createdAt.toISOString(),
    updatedAt: l.updatedAt.toISOString(),
  };
}

function toModuleView(
  m: CourseModuleRecord,
  lessons: CourseLessonView[],
): CourseModuleView {
  return {
    id: m.id,
    courseId: m.courseId,
    title: m.title,
    description: m.description,
    position: m.position,
    isPublished: m.isPublished,
    lessons,
    createdAt: m.createdAt.toISOString(),
    updatedAt: m.updatedAt.toISOString(),
  };
}

function sanitizeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "asset";
}

async function resolveReadableCourse(
  request: FastifyRequest,
  stores: PlatformStores,
  courseId: string,
): Promise<CourseRecord> {
  const tenantCtx = request.tenantCtx!;
  const course = await stores.courses.findByIdForTenant(tenantCtx.tenant.id, courseId);
  if (!course) {
    throw new NotFoundError("Course not found");
  }
  if (!tenantCtx.permissions.has(PERMISSIONS.COURSES_READ_ALL)) {
    const assigned = await stores.courses.isUserAssignedToCourse(
      tenantCtx.tenant.id,
      course.id,
      request.auth!.userId,
    );
    if (!assigned) {
      throw new ForbiddenError("You are not assigned to this course");
    }
  }
  return course;
}

async function resolveEditableCourse(
  request: FastifyRequest,
  stores: PlatformStores,
  courseId: string,
): Promise<CourseRecord> {
  const tenantCtx = request.tenantCtx!;
  requireTenantWritable(tenantCtx.tenant.status);

  const course = await stores.courses.findByIdForTenant(tenantCtx.tenant.id, courseId);
  if (!course) {
    throw new NotFoundError("Course not found");
  }
  if (!tenantCtx.permissions.has(PERMISSIONS.COURSES_UPDATE_ALL)) {
    const assigned = await stores.courses.isUserAssignedToCourse(
      tenantCtx.tenant.id,
      course.id,
      request.auth!.userId,
    );
    if (!assigned) {
      throw new ForbiddenError("You are not assigned to edit this course");
    }
  }
  return course;
}

export function registerCourseRoutes(
  app: FastifyInstance,
  stores: PlatformStores,
  resolveTenant: (req: never) => Promise<void>,
  env?: AppEnv,
) {
  const readCoursePre = [
    resolveTenant as never,
    requireAnyPermission([PERMISSIONS.COURSES_READ_ALL, PERMISSIONS.COURSES_READ_ASSIGNED]),
  ];

  const editCoursePre = [
    resolveTenant as never,
    requireAnyPermission([PERMISSIONS.COURSES_UPDATE_ALL, PERMISSIONS.COURSES_UPDATE_ASSIGNED]),
  ];

  // --- Courses CRUD & Lifecycle ---

  app.get("/courses", { preHandler: readCoursePre }, async (request, reply) => {
    const tenantCtx = request.tenantCtx!;
    const query = courseListQuerySchema.parse(request.query ?? {});
    const canReadAll = tenantCtx.permissions.has(PERMISSIONS.COURSES_READ_ALL);
    const courses = canReadAll
      ? await stores.courses.listAllForTenant(tenantCtx.tenant.id, query)
      : await stores.courses.listAssignedForUser(tenantCtx.tenant.id, request.auth!.userId, query);

    return reply.send(ok(courses.map(toCourseView)));
  });

  app.post(
    "/courses",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.COURSES_CREATE)] },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      requireTenantWritable(tenantCtx.tenant.status);

      const input = createCourseSchema.parse(request.body);
      const course = await stores.courses.createCourse({
        tenantId: tenantCtx.tenant.id,
        title: input.title,
        slug: input.slug,
        description: input.description ?? null,
        category: input.category ?? null,
        level: input.level,
        thumbnailUrl: input.thumbnailUrl ?? null,
        estimatedDurationMinutes: input.estimatedDurationMinutes ?? null,
        createdByUserId: request.auth!.userId,
      });

      await stores.audit.append({
        tenantId: tenantCtx.tenant.id,
        actorUserId: request.auth!.userId,
        action: "courses.created",
        resourceType: "course",
        resourceId: course.id,
        metadata: { slug: course.slug, level: course.level, category: course.category },
        ipAddress: request.ip,
      });

      return reply.status(201).send(ok(toCourseView(course)));
    },
  );

  app.get("/courses/:id", { preHandler: readCoursePre }, async (request, reply) => {
    const params = z.object({ id: z.string().uuid() }).parse(request.params);
    const course = await resolveReadableCourse(request, stores, params.id);
    return reply.send(ok(toCourseView(course)));
  });

  app.patch("/courses/:id", { preHandler: editCoursePre }, async (request, reply) => {
    const params = z.object({ id: z.string().uuid() }).parse(request.params);
    const course = await resolveEditableCourse(request, stores, params.id);
    const input = updateCourseSchema.parse(request.body);

    const updated = await stores.courses.updateCourse(
      request.tenantCtx!.tenant.id,
      course.id,
      input,
    );

    await stores.audit.append({
      tenantId: request.tenantCtx!.tenant.id,
      actorUserId: request.auth!.userId,
      action: "courses.updated",
      resourceType: "course",
      resourceId: course.id,
      metadata: input as Record<string, unknown>,
      ipAddress: request.ip,
    });

    return reply.send(ok(toCourseView(updated)));
  });

  app.post(
    "/courses/:id/status",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.COURSES_PUBLISH)] },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      requireTenantWritable(tenantCtx.tenant.status);

      const params = z.object({ id: z.string().uuid() }).parse(request.params);
      const input = updateCourseStatusSchema.parse(request.body);

      const course = await stores.courses.findByIdForTenant(tenantCtx.tenant.id, params.id);
      if (!course) {
        throw new NotFoundError("Course not found");
      }

      if (course.status !== input.status) {
        const allowed = ALLOWED_STATUS_TRANSITIONS[course.status];
        if (!allowed.includes(input.status)) {
          throw new ValidationError(
            `Cannot transition course from ${course.status} to ${input.status}`,
          );
        }
      }

      let publishedAt = course.publishedAt;
      let scheduledPublishAt: Date | null = null;

      if (input.status === "PUBLISHED" || input.status === "SCHEDULED") {
        const [modules, lessons] = await Promise.all([
          stores.courses.listModulesForCourse(tenantCtx.tenant.id, course.id),
          stores.courses.listLessonsForCourse(tenantCtx.tenant.id, course.id),
        ]);
        if (modules.length === 0 || lessons.length === 0) {
          throw new ValidationError(
            "Course must contain at least one module and one lesson before publishing or scheduling",
          );
        }
      }

      if (input.status === "SCHEDULED") {
        if (!input.scheduledPublishAt) {
          throw new ValidationError(
            "A future scheduledPublishAt ISO timestamp is required when scheduling a course",
          );
        }
        const scheduledDate = new Date(input.scheduledPublishAt);
        if (Number.isNaN(scheduledDate.getTime()) || scheduledDate.getTime() <= Date.now()) {
          throw new ValidationError("scheduledPublishAt must be in the future");
        }
        scheduledPublishAt = scheduledDate;
      } else if (input.status === "PUBLISHED") {
        publishedAt = course.publishedAt ?? new Date();
        scheduledPublishAt = null;
      }

      const updated = await stores.courses.updateCourse(tenantCtx.tenant.id, course.id, {
        status: input.status,
        publishedAt,
        scheduledPublishAt,
      });

      await stores.audit.append({
        tenantId: tenantCtx.tenant.id,
        actorUserId: request.auth!.userId,
        action: "courses.status_changed",
        resourceType: "course",
        resourceId: course.id,
        metadata: {
          from: course.status,
          to: input.status,
          ...(input.reason ? { reason: input.reason } : {}),
          ...(scheduledPublishAt ? { scheduledPublishAt: scheduledPublishAt.toISOString() } : {}),
        },
        ipAddress: request.ip,
      });

      return reply.send(ok(toCourseView(updated)));
    },
  );

  // --- Full Curriculum Tree ---

  app.get("/courses/:id/curriculum", { preHandler: readCoursePre }, async (request, reply) => {
    const tenantCtx = request.tenantCtx!;
    const params = z.object({ id: z.string().uuid() }).parse(request.params);
    const course = await resolveReadableCourse(request, stores, params.id);

    const [modules, lessons, attachments, assignments] = await Promise.all([
      stores.courses.listModulesForCourse(tenantCtx.tenant.id, course.id),
      stores.courses.listLessonsForCourse(tenantCtx.tenant.id, course.id),
      stores.courses.listAttachmentsForCourse(tenantCtx.tenant.id, course.id),
      stores.courses.listAssignmentsForCourse(tenantCtx.tenant.id, course.id),
    ]);

    const attachmentsByLesson = new Map<string, LessonAttachmentRecord[]>();
    for (const att of attachments) {
      const list = attachmentsByLesson.get(att.lessonId) ?? [];
      list.push(att);
      attachmentsByLesson.set(att.lessonId, list);
    }

    const lessonsByModule = new Map<string, CourseLessonView[]>();
    for (const lesson of lessons) {
      const list = lessonsByModule.get(lesson.moduleId) ?? [];
      list.push(toLessonView(lesson, attachmentsByLesson.get(lesson.id) ?? []));
      lessonsByModule.set(lesson.moduleId, list);
    }

    const curriculum: CourseCurriculumView = {
      course: toCourseView({
        ...course,
        moduleCount: modules.length,
        lessonCount: lessons.length,
      }),
      modules: modules.map((m) => toModuleView(m, lessonsByModule.get(m.id) ?? [])),
      assignments: assignments.map(toAssignmentDetailView),
    };

    return reply.send(ok(curriculum));
  });

  // --- Staff Assignments ---

  app.get("/courses/:id/assignments", { preHandler: readCoursePre }, async (request, reply) => {
    const params = z.object({ id: z.string().uuid() }).parse(request.params);
    const course = await resolveReadableCourse(request, stores, params.id);
    const assignments = await stores.courses.listAssignmentsForCourse(
      request.tenantCtx!.tenant.id,
      course.id,
    );
    return reply.send(ok(assignments.map(toAssignmentDetailView)));
  });

  app.post(
    "/courses/:id/assignments",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.COURSES_UPDATE_ALL)] },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      requireTenantWritable(tenantCtx.tenant.status);

      const params = z.object({ id: z.string().uuid() }).parse(request.params);
      const input = assignCourseStaffSchema.parse(request.body);

      const course = await stores.courses.findByIdForTenant(tenantCtx.tenant.id, params.id);
      if (!course) {
        throw new NotFoundError("Course not found");
      }

      const targetMember = await stores.tenants.findMembership(tenantCtx.tenant.id, input.userId);
      if (!targetMember) {
        throw new NotFoundError("Staff user is not a member of this tenant");
      }

      const assignment = await stores.courses.assignStaff({
        tenantId: tenantCtx.tenant.id,
        courseId: course.id,
        userId: input.userId,
        assignmentRole: input.assignmentRole,
        assignedByUserId: request.auth!.userId,
      });

      await stores.audit.append({
        tenantId: tenantCtx.tenant.id,
        actorUserId: request.auth!.userId,
        action: "courses.staff_assigned",
        resourceType: "course_assignment",
        resourceId: assignment.id,
        metadata: { courseId: course.id, staffUserId: input.userId, role: input.assignmentRole },
        ipAddress: request.ip,
      });

      return reply.status(201).send(ok(assignment));
    },
  );

  app.delete(
    "/courses/:id/assignments/:userId",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.COURSES_UPDATE_ALL)] },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      requireTenantWritable(tenantCtx.tenant.status);

      const params = z
        .object({ id: z.string().uuid(), userId: z.string().uuid() })
        .parse(request.params);

      const course = await stores.courses.findByIdForTenant(tenantCtx.tenant.id, params.id);
      if (!course) {
        throw new NotFoundError("Course not found");
      }

      await stores.courses.removeStaffAssignment(tenantCtx.tenant.id, course.id, params.userId);

      await stores.audit.append({
        tenantId: tenantCtx.tenant.id,
        actorUserId: request.auth!.userId,
        action: "courses.staff_unassigned",
        resourceType: "course_assignment",
        resourceId: course.id,
        metadata: { courseId: course.id, staffUserId: params.userId },
        ipAddress: request.ip,
      });

      return reply.send(ok({ removed: true, userId: params.userId }));
    },
  );

  // --- Modules ---

  app.post("/courses/:id/modules", { preHandler: editCoursePre }, async (request, reply) => {
    const tenantCtx = request.tenantCtx!;
    const params = z.object({ id: z.string().uuid() }).parse(request.params);
    const course = await resolveEditableCourse(request, stores, params.id);
    const input = createModuleSchema.parse(request.body);

    const mod = await stores.courses.createModule({
      tenantId: tenantCtx.tenant.id,
      courseId: course.id,
      title: input.title,
      description: input.description ?? null,
      isPublished: input.isPublished,
    });

    await stores.audit.append({
      tenantId: tenantCtx.tenant.id,
      actorUserId: request.auth!.userId,
      action: "courses.module_created",
      resourceType: "course_module",
      resourceId: mod.id,
      metadata: { courseId: course.id, title: mod.title, position: mod.position },
      ipAddress: request.ip,
    });

    return reply.status(201).send(ok(toModuleView(mod, [])));
  });

  app.patch(
    "/courses/:id/modules/:moduleId",
    { preHandler: editCoursePre },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      const params = z
        .object({ id: z.string().uuid(), moduleId: z.string().uuid() })
        .parse(request.params);
      const course = await resolveEditableCourse(request, stores, params.id);
      const input = updateModuleSchema.parse(request.body);

      const updated = await stores.courses.updateModule(
        tenantCtx.tenant.id,
        course.id,
        params.moduleId,
        input,
      );

      await stores.audit.append({
        tenantId: tenantCtx.tenant.id,
        actorUserId: request.auth!.userId,
        action: "courses.module_updated",
        resourceType: "course_module",
        resourceId: updated.id,
        metadata: { courseId: course.id, ...input },
        ipAddress: request.ip,
      });

      return reply.send(ok(toModuleView(updated, [])));
    },
  );

  app.delete(
    "/courses/:id/modules/:moduleId",
    { preHandler: editCoursePre },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      const params = z
        .object({ id: z.string().uuid(), moduleId: z.string().uuid() })
        .parse(request.params);
      const course = await resolveEditableCourse(request, stores, params.id);

      await stores.courses.deleteModule(tenantCtx.tenant.id, course.id, params.moduleId);

      await stores.audit.append({
        tenantId: tenantCtx.tenant.id,
        actorUserId: request.auth!.userId,
        action: "courses.module_deleted",
        resourceType: "course_module",
        resourceId: params.moduleId,
        metadata: { courseId: course.id },
        ipAddress: request.ip,
      });

      return reply.send(ok({ deleted: true, moduleId: params.moduleId }));
    },
  );

  app.put(
    "/courses/:id/modules/reorder",
    { preHandler: editCoursePre },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      const params = z.object({ id: z.string().uuid() }).parse(request.params);
      const course = await resolveEditableCourse(request, stores, params.id);
      const input = reorderModulesSchema.parse(request.body);

      const reordered = await stores.courses.reorderModules(
        tenantCtx.tenant.id,
        course.id,
        input.moduleIds,
      );

      await stores.audit.append({
        tenantId: tenantCtx.tenant.id,
        actorUserId: request.auth!.userId,
        action: "courses.modules_reordered",
        resourceType: "course",
        resourceId: course.id,
        metadata: { moduleIds: input.moduleIds },
        ipAddress: request.ip,
      });

      return reply.send(ok(reordered.map((m) => toModuleView(m, []))));
    },
  );

  // --- Lessons ---

  app.post(
    "/courses/:id/modules/:moduleId/lessons",
    { preHandler: editCoursePre },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      const params = z
        .object({ id: z.string().uuid(), moduleId: z.string().uuid() })
        .parse(request.params);
      const course = await resolveEditableCourse(request, stores, params.id);
      const input = createLessonSchema.parse(request.body);

      const lesson = await stores.courses.createLesson({
        tenantId: tenantCtx.tenant.id,
        courseId: course.id,
        moduleId: params.moduleId,
        title: input.title,
        contentType: input.contentType,
        summary: input.summary ?? null,
        bodyMarkdown: input.bodyMarkdown ?? null,
        durationMinutes: input.durationMinutes ?? null,
        isFreePreview: input.isFreePreview,
        videoProvider: input.videoProvider ?? null,
        streamVideoUid: input.streamVideoUid ?? null,
        videoPlaybackUrl: input.videoPlaybackUrl ?? null,
      });

      await stores.audit.append({
        tenantId: tenantCtx.tenant.id,
        actorUserId: request.auth!.userId,
        action: "courses.lesson_created",
        resourceType: "course_lesson",
        resourceId: lesson.id,
        metadata: {
          courseId: course.id,
          moduleId: params.moduleId,
          contentType: lesson.contentType,
          title: lesson.title,
        },
        ipAddress: request.ip,
      });

      return reply.status(201).send(ok(toLessonView(lesson, [])));
    },
  );

  app.patch(
    "/courses/:id/lessons/:lessonId",
    { preHandler: editCoursePre },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      const params = z
        .object({ id: z.string().uuid(), lessonId: z.string().uuid() })
        .parse(request.params);
      const course = await resolveEditableCourse(request, stores, params.id);
      const input = updateLessonSchema.parse(request.body);

      const updated = await stores.courses.updateLesson(
        tenantCtx.tenant.id,
        course.id,
        params.lessonId,
        input,
      );

      await stores.audit.append({
        tenantId: tenantCtx.tenant.id,
        actorUserId: request.auth!.userId,
        action: "courses.lesson_updated",
        resourceType: "course_lesson",
        resourceId: updated.id,
        metadata: { courseId: course.id, ...input },
        ipAddress: request.ip,
      });

      return reply.send(ok(toLessonView(updated, [])));
    },
  );

  app.delete(
    "/courses/:id/lessons/:lessonId",
    { preHandler: editCoursePre },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      const params = z
        .object({ id: z.string().uuid(), lessonId: z.string().uuid() })
        .parse(request.params);
      const course = await resolveEditableCourse(request, stores, params.id);

      await stores.courses.deleteLesson(tenantCtx.tenant.id, course.id, params.lessonId);

      await stores.audit.append({
        tenantId: tenantCtx.tenant.id,
        actorUserId: request.auth!.userId,
        action: "courses.lesson_deleted",
        resourceType: "course_lesson",
        resourceId: params.lessonId,
        metadata: { courseId: course.id },
        ipAddress: request.ip,
      });

      return reply.send(ok({ deleted: true, lessonId: params.lessonId }));
    },
  );

  app.put(
    "/courses/:id/modules/:moduleId/lessons/reorder",
    { preHandler: editCoursePre },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      const params = z
        .object({ id: z.string().uuid(), moduleId: z.string().uuid() })
        .parse(request.params);
      const course = await resolveEditableCourse(request, stores, params.id);
      const input = reorderLessonsSchema.parse(request.body);

      const reordered = await stores.courses.reorderLessons(
        tenantCtx.tenant.id,
        course.id,
        params.moduleId,
        input.lessonIds,
      );

      await stores.audit.append({
        tenantId: tenantCtx.tenant.id,
        actorUserId: request.auth!.userId,
        action: "courses.lessons_reordered",
        resourceType: "course_module",
        resourceId: params.moduleId,
        metadata: { courseId: course.id, lessonIds: input.lessonIds },
        ipAddress: request.ip,
      });

      return reply.send(ok(reordered.map((l) => toLessonView(l, []))));
    },
  );

  // --- Media Upload Intents & Lesson Attachments (Cloudflare R2 / Stream) ---

  app.post(
    "/courses/:id/media/upload-intent",
    { preHandler: editCoursePre },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      const params = z.object({ id: z.string().uuid() }).parse(request.params);
      const course = await resolveEditableCourse(request, stores, params.id);
      const input = createMediaUploadIntentSchema.parse(request.body);

      const uploadId = randomUUID();
      const safeName = sanitizeFileName(input.fileName);
      const provider = input.kind === "VIDEO" ? "CLOUDFLARE_STREAM" : "CLOUDFLARE_R2";
      const storageKey = `tenants/${tenantCtx.tenant.id}/courses/${course.id}/${input.kind.toLowerCase()}/${uploadId}-${safeName}`;
      const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

      let uploadUrl: string;
      let resolvedUploadId: string = uploadId;
      if (provider === "CLOUDFLARE_STREAM") {
        const direct = await createStreamDirectUpload(env, {
          uploadId,
          tenantId: tenantCtx.tenant.id,
          courseId: course.id,
          fileName: safeName,
        });
        uploadUrl = direct.uploadUrl;
        resolvedUploadId = direct.uid;
      } else {
        uploadUrl = createR2UploadUrl(env, storageKey, 15 * 60);
      }

      const intent: MediaUploadIntentView = {
        uploadId: resolvedUploadId,
        provider,
        storageKey,
        uploadUrl,
        method: provider === "CLOUDFLARE_STREAM" ? "POST" : "PUT",
        expiresAt,
        maxSizeBytes: MAX_ATTACHMENT_SIZE_BYTES,
      };

      await stores.audit.append({
        tenantId: tenantCtx.tenant.id,
        actorUserId: request.auth!.userId,
        action: "courses.media_upload_intent_created",
        resourceType: "course",
        resourceId: course.id,
        metadata: { provider, storageKey, mimeType: input.mimeType, sizeBytes: input.sizeBytes },
        ipAddress: request.ip,
      });

      return reply.status(201).send(ok(intent));
    },
  );

  app.post(
    "/courses/:id/lessons/:lessonId/attachments",
    { preHandler: editCoursePre },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      const params = z
        .object({ id: z.string().uuid(), lessonId: z.string().uuid() })
        .parse(request.params);
      const course = await resolveEditableCourse(request, stores, params.id);
      const input = createAttachmentSchema.parse(request.body);

      const expectedPrefix = `tenants/${tenantCtx.tenant.id}/courses/${course.id}/`;
      const storageKey =
        input.storageKey ??
        `${expectedPrefix}lessons/${params.lessonId}/${randomUUID()}-${sanitizeFileName(input.fileName)}`;

      if (!storageKey.startsWith(expectedPrefix) || storageKey.includes("..")) {
        throw new ValidationError(
          "storageKey must be scoped to this tenant and course namespace",
        );
      }

      const attachment = await stores.courses.createAttachment({
        tenantId: tenantCtx.tenant.id,
        courseId: course.id,
        lessonId: params.lessonId,
        title: input.title,
        fileName: input.fileName,
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes,
        storageProvider: input.storageProvider,
        storageKey,
        publicUrl: input.publicUrl ?? null,
        uploadedByUserId: request.auth!.userId,
      });

      await stores.audit.append({
        tenantId: tenantCtx.tenant.id,
        actorUserId: request.auth!.userId,
        action: "courses.attachment_added",
        resourceType: "lesson_attachment",
        resourceId: attachment.id,
        metadata: {
          courseId: course.id,
          lessonId: params.lessonId,
          fileName: attachment.fileName,
          mimeType: attachment.mimeType,
          storageProvider: attachment.storageProvider,
        },
        ipAddress: request.ip,
      });

      return reply.status(201).send(ok(toAttachmentView(attachment)));
    },
  );

  app.delete(
    "/courses/:id/lessons/:lessonId/attachments/:attachmentId",
    { preHandler: editCoursePre },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      const params = z
        .object({
          id: z.string().uuid(),
          lessonId: z.string().uuid(),
          attachmentId: z.string().uuid(),
        })
        .parse(request.params);
      const course = await resolveEditableCourse(request, stores, params.id);

      await stores.courses.deleteAttachment(
        tenantCtx.tenant.id,
        course.id,
        params.lessonId,
        params.attachmentId,
      );

      await stores.audit.append({
        tenantId: tenantCtx.tenant.id,
        actorUserId: request.auth!.userId,
        action: "courses.attachment_deleted",
        resourceType: "lesson_attachment",
        resourceId: params.attachmentId,
        metadata: { courseId: course.id, lessonId: params.lessonId },
        ipAddress: request.ip,
      });

      return reply.send(ok({ deleted: true, attachmentId: params.attachmentId }));
    },
  );
}
