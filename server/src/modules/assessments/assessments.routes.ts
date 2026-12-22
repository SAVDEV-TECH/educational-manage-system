import { randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  createAssessmentSchema,
  createQuestionSchema,
  ERROR_CODES,
  gradeAttemptSchema,
  PERMISSIONS,
  submitAttemptSchema,
  updateAssessmentSchema,
  type AssessmentAttemptView,
  type AssessmentQuestionView,
  type AssessmentView,
  type CertificateView,
  type PublicCertificateVerificationView,
} from "@edu/types";
import type { AppEnv } from "../../core/env.js";
import { ok } from "../../core/envelope.js";
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "../../core/errors.js";
import { requireAnyPermission, requirePermission } from "../../core/rbac.js";
import { requireTenantWritable } from "../../core/tenant-context.js";
import type { EmailService } from "../../integrations/email.js";
import { notifyLinkedGuardians } from "../notifications/guardian-alerts.js";
import type {
  AssessmentAttemptRecord,
  AssessmentQuestionRecord,
  AssessmentRecord,
  CertificateRecord,
  PlatformStores,
} from "../../repositories/contracts.js";

function toQuestionView(
  q: AssessmentQuestionRecord,
  includeAnswerKey: boolean,
): AssessmentQuestionView {
  return {
    id: q.id,
    assessmentId: q.assessmentId,
    questionType: q.questionType,
    prompt: q.prompt,
    options: q.options,
    ...(includeAnswerKey ? { correctAnswer: q.correctAnswer } : {}),
    points: q.points,
    position: q.position,
  };
}

function toAssessmentView(a: AssessmentRecord, includeAnswerKey: boolean): AssessmentView {
  const totalPoints = a.questions.reduce((sum, q) => sum + q.points, 0);
  return {
    id: a.id,
    tenantId: a.tenantId,
    courseId: a.courseId,
    lessonId: a.lessonId,
    title: a.title,
    description: a.description,
    kind: a.kind,
    passScorePercent: a.passScorePercent,
    timeLimitMinutes: a.timeLimitMinutes,
    maxAttempts: a.maxAttempts,
    isPublished: a.isPublished,
    questionCount: a.questions.length,
    totalPoints,
    questions: a.questions.map((q) => toQuestionView(q, includeAnswerKey)),
    createdAt: a.createdAt.toISOString(),
    updatedAt: a.updatedAt.toISOString(),
  };
}

function toAttemptView(att: AssessmentAttemptRecord): AssessmentAttemptView {
  return {
    id: att.id,
    tenantId: att.tenantId,
    assessmentId: att.assessmentId,
    assessmentTitle: att.assessmentTitle,
    courseId: att.courseId,
    userId: att.userId,
    userEmail: att.userEmail,
    userFullName: att.userFullName,
    attemptNumber: att.attemptNumber,
    status: att.status,
    answers: att.answers,
    questionScores: att.questionScores,
    earnedPoints: att.earnedPoints,
    totalPoints: att.totalPoints,
    scorePercent: att.scorePercent,
    passed: att.passed,
    feedback: att.feedback,
    gradedByUserId: att.gradedByUserId,
    startedAt: att.startedAt.toISOString(),
    expiresAt: att.expiresAt ? att.expiresAt.toISOString() : null,
    submittedAt: att.submittedAt ? att.submittedAt.toISOString() : null,
    gradedAt: att.gradedAt ? att.gradedAt.toISOString() : null,
  };
}

function toCertificateView(c: CertificateRecord): CertificateView {
  return {
    id: c.id,
    tenantId: c.tenantId,
    tenantName: c.tenantName,
    userId: c.userId,
    userEmail: c.userEmail,
    userFullName: c.userFullName,
    courseId: c.courseId,
    courseTitle: c.courseTitle,
    entitlementId: c.entitlementId,
    certificateCode: c.certificateCode,
    status: c.status,
    issuedAt: c.issuedAt.toISOString(),
    revokedAt: c.revokedAt ? c.revokedAt.toISOString() : null,
    revokedReason: c.revokedReason,
  };
}

async function isCourseStaff(
  request: FastifyRequest,
  stores: PlatformStores,
  courseId: string,
  requireEdit = false,
): Promise<boolean> {
  const tenantCtx = request.tenantCtx!;
  if (requireEdit) {
    if (tenantCtx.permissions.has(PERMISSIONS.COURSES_UPDATE_ALL)) return true;
    if (tenantCtx.permissions.has(PERMISSIONS.COURSES_UPDATE_ASSIGNED)) {
      return stores.courses.isUserAssignedToCourse(
        tenantCtx.tenant.id,
        courseId,
        request.auth!.userId,
      );
    }
    return false;
  }
  if (tenantCtx.permissions.has(PERMISSIONS.COURSES_READ_ALL)) return true;
  if (tenantCtx.permissions.has(PERMISSIONS.COURSES_READ_ASSIGNED)) {
    return stores.courses.isUserAssignedToCourse(
      tenantCtx.tenant.id,
      courseId,
      request.auth!.userId,
    );
  }
  return false;
}

async function findActiveCourseEnrolment(
  stores: PlatformStores,
  tenantId: string,
  userId: string,
  courseId: string,
) {
  const nowMs = Date.now();
  const enrolments = await stores.commercial.listEnrolmentsForUser(tenantId, userId);
  return (
    enrolments
      .filter((e) => e.courseId === courseId && e.status === "ACTIVE" && e.expiresAt.getTime() > nowMs)
      .sort((a, b) => b.expiresAt.getTime() - a.expiresAt.getTime())[0] ?? null
  );
}

function generateCertificateCode(tenantSlug: string): string {
  const prefix = tenantSlug.replace(/[^a-z0-9]/gi, "").slice(0, 6).toUpperCase() || "EDU";
  const year = new Date().getUTCFullYear();
  const token = randomBytes(4).toString("hex").toUpperCase();
  return `CERT-${prefix}-${year}-${token}`;
}

export function registerAssessmentRoutes(
  app: FastifyInstance,
  stores: PlatformStores,
  resolveTenant: (req: never) => Promise<void>,
  env?: AppEnv,
  emailService?: EmailService,
) {
  const editCoursePre = [
    resolveTenant as never,
    requireAnyPermission([PERMISSIONS.COURSES_UPDATE_ALL, PERMISSIONS.COURSES_UPDATE_ASSIGNED]),
  ];

  // --- List Assessments for a Course (Staff see answer keys; enrolled learners see published only) ---

  app.get(
    "/courses/:courseId/assessments",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.TENANT_READ)] },
    async (request, reply) => {
      const tenantId = request.tenantCtx!.tenant.id;
      const params = z.object({ courseId: z.string().uuid() }).parse(request.params);
      const course = await stores.courses.findByIdForTenant(tenantId, params.courseId);
      if (!course) {
        throw new NotFoundError("Course not found");
      }

      const staff = await isCourseStaff(request, stores, course.id, false);
      if (!staff) {
        const activeEnr = await findActiveCourseEnrolment(
          stores,
          tenantId,
          request.auth!.userId,
          course.id,
        );
        if (!activeEnr) {
          throw new AppError(
            403,
            ERROR_CODES.ENTITLEMENT_REQUIRED,
            "An active course enrolment is required to access assessments",
          );
        }
      }

      const list = await stores.assessments.listAssessmentsForCourse(tenantId, course.id);
      const visible = staff ? list : list.filter((a) => a.isPublished);
      return reply.send(ok(visible.map((a) => toAssessmentView(a, staff))));
    },
  );

  // --- Create Assessment ---

  app.post(
    "/courses/:courseId/assessments",
    { preHandler: editCoursePre },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      requireTenantWritable(tenantCtx.tenant.status);

      const params = z.object({ courseId: z.string().uuid() }).parse(request.params);
      const course = await stores.courses.findByIdForTenant(tenantCtx.tenant.id, params.courseId);
      if (!course) throw new NotFoundError("Course not found");

      const canEdit = await isCourseStaff(request, stores, course.id, true);
      if (!canEdit) {
        throw new ForbiddenError("You are not assigned to edit assessments in this course");
      }

      const input = createAssessmentSchema.parse(request.body);
      const created = await stores.assessments.createAssessment({
        tenantId: tenantCtx.tenant.id,
        courseId: course.id,
        lessonId: input.lessonId ?? null,
        title: input.title,
        description: input.description ?? null,
        kind: input.kind,
        passScorePercent: input.passScorePercent,
        timeLimitMinutes: input.timeLimitMinutes ?? null,
        maxAttempts: input.maxAttempts,
        isPublished: input.isPublished,
        createdByUserId: request.auth!.userId,
        questions: input.questions?.map((q) => ({
          questionType: q.questionType,
          prompt: q.prompt,
          options: q.questionType === "TRUE_FALSE" ? ["true", "false"] : q.options,
          correctAnswer: q.correctAnswer ?? null,
          points: q.points,
        })),
      });

      await stores.audit.append({
        tenantId: tenantCtx.tenant.id,
        actorUserId: request.auth!.userId,
        action: "assessments.created",
        resourceType: "assessment",
        resourceId: created.id,
        metadata: { courseId: course.id, title: created.title, kind: created.kind },
        ipAddress: request.ip,
      });

      return reply.status(201).send(ok(toAssessmentView(created, true)));
    },
  );

  // --- Update Assessment ---

  app.patch(
    "/courses/:courseId/assessments/:assessmentId",
    { preHandler: editCoursePre },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      requireTenantWritable(tenantCtx.tenant.status);

      const params = z
        .object({ courseId: z.string().uuid(), assessmentId: z.string().uuid() })
        .parse(request.params);
      const canEdit = await isCourseStaff(request, stores, params.courseId, true);
      if (!canEdit) {
        throw new ForbiddenError("You are not assigned to edit assessments in this course");
      }

      const existing = await stores.assessments.findAssessmentByIdForTenant(
        tenantCtx.tenant.id,
        params.assessmentId,
      );
      if (!existing || existing.courseId !== params.courseId) {
        throw new NotFoundError("Assessment not found");
      }

      const input = updateAssessmentSchema.parse(request.body);
      if (input.isPublished === true && existing.questions.length === 0) {
        throw new ValidationError("Add at least one question before publishing an assessment");
      }

      const updated = await stores.assessments.updateAssessment(
        tenantCtx.tenant.id,
        existing.id,
        input,
      );

      await stores.audit.append({
        tenantId: tenantCtx.tenant.id,
        actorUserId: request.auth!.userId,
        action: "assessments.updated",
        resourceType: "assessment",
        resourceId: updated.id,
        metadata: input as Record<string, unknown>,
        ipAddress: request.ip,
      });

      return reply.send(ok(toAssessmentView(updated, true)));
    },
  );

  // --- Questions CRUD ---

  app.post(
    "/courses/:courseId/assessments/:assessmentId/questions",
    { preHandler: editCoursePre },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      requireTenantWritable(tenantCtx.tenant.status);

      const params = z
        .object({ courseId: z.string().uuid(), assessmentId: z.string().uuid() })
        .parse(request.params);
      const canEdit = await isCourseStaff(request, stores, params.courseId, true);
      if (!canEdit) {
        throw new ForbiddenError("You are not assigned to edit assessments in this course");
      }

      const existing = await stores.assessments.findAssessmentByIdForTenant(
        tenantCtx.tenant.id,
        params.assessmentId,
      );
      if (!existing || existing.courseId !== params.courseId) {
        throw new NotFoundError("Assessment not found");
      }

      const input = createQuestionSchema.parse(request.body);
      const question = await stores.assessments.addQuestion({
        tenantId: tenantCtx.tenant.id,
        assessmentId: existing.id,
        questionType: input.questionType,
        prompt: input.prompt,
        options: input.questionType === "TRUE_FALSE" ? ["true", "false"] : input.options,
        correctAnswer: input.correctAnswer ?? null,
        points: input.points,
      });

      return reply.status(201).send(ok(toQuestionView(question, true)));
    },
  );

  app.delete(
    "/courses/:courseId/assessments/:assessmentId/questions/:questionId",
    { preHandler: editCoursePre },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      requireTenantWritable(tenantCtx.tenant.status);

      const params = z
        .object({
          courseId: z.string().uuid(),
          assessmentId: z.string().uuid(),
          questionId: z.string().uuid(),
        })
        .parse(request.params);
      const canEdit = await isCourseStaff(request, stores, params.courseId, true);
      if (!canEdit) {
        throw new ForbiddenError("You are not assigned to edit assessments in this course");
      }

      await stores.assessments.deleteQuestion(
        tenantCtx.tenant.id,
        params.assessmentId,
        params.questionId,
      );
      return reply.send(ok({ deleted: true, questionId: params.questionId }));
    },
  );

  // --- Start Attempt (Active enrolled learner; allowed during SOFT_FROZEN) ---

  app.post(
    "/assessments/:assessmentId/attempts",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.TENANT_READ)] },
    async (request, reply) => {
      const tenantId = request.tenantCtx!.tenant.id;
      const userId = request.auth!.userId;
      const params = z.object({ assessmentId: z.string().uuid() }).parse(request.params);

      const assessment = await stores.assessments.findAssessmentByIdForTenant(
        tenantId,
        params.assessmentId,
      );
      if (!assessment || !assessment.isPublished) {
        throw new NotFoundError("Published assessment not found");
      }
      if (assessment.questions.length === 0) {
        throw new ValidationError("Assessment has no questions configured");
      }

      const staff = await isCourseStaff(request, stores, assessment.courseId, false);
      if (!staff) {
        const activeEnr = await findActiveCourseEnrolment(
          stores,
          tenantId,
          userId,
          assessment.courseId,
        );
        if (!activeEnr) {
          throw new AppError(
            403,
            ERROR_CODES.ENTITLEMENT_REQUIRED,
            "An active course enrolment is required to start this assessment",
          );
        }
      }

      const priorAttempts = await stores.assessments.listAttemptsForAssessment(
        tenantId,
        assessment.id,
        userId,
      );
      if (priorAttempts.length >= assessment.maxAttempts) {
        throw new ConflictError(
          `Maximum attempts (${assessment.maxAttempts}) reached for this assessment`,
        );
      }

      const totalPoints = assessment.questions.reduce((sum, q) => sum + q.points, 0);
      const expiresAt = assessment.timeLimitMinutes
        ? new Date(Date.now() + assessment.timeLimitMinutes * 60 * 1000)
        : null;

      const attempt = await stores.assessments.createAttempt({
        tenantId,
        assessmentId: assessment.id,
        courseId: assessment.courseId,
        userId,
        attemptNumber: priorAttempts.length + 1,
        totalPoints,
        expiresAt,
      });

      return reply.status(201).send(
        ok({
          attempt: toAttemptView(attempt),
          questions: assessment.questions.map((q) => toQuestionView(q, false)),
        }),
      );
    },
  );

  // --- Submit Attempt (Auto-grades MCQ / TRUE_FALSE; flags SHORT_ANSWER for teacher review) ---

  app.post(
    "/assessments/:assessmentId/attempts/:attemptId/submit",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.TENANT_READ)] },
    async (request, reply) => {
      const tenantId = request.tenantCtx!.tenant.id;
      const userId = request.auth!.userId;
      const params = z
        .object({ assessmentId: z.string().uuid(), attemptId: z.string().uuid() })
        .parse(request.params);
      const input = submitAttemptSchema.parse(request.body);

      const assessment = await stores.assessments.findAssessmentByIdForTenant(
        tenantId,
        params.assessmentId,
      );
      if (!assessment) throw new NotFoundError("Assessment not found");

      const attempt = await stores.assessments.findAttemptByIdForTenant(tenantId, params.attemptId);
      if (!attempt || attempt.assessmentId !== assessment.id) {
        throw new NotFoundError("Assessment attempt not found");
      }
      if (attempt.userId !== userId) {
        throw new ForbiddenError("You can only submit your own attempt");
      }
      if (attempt.status !== "IN_PROGRESS") {
        throw new ConflictError("Attempt has already been submitted");
      }

      const now = new Date();
      if (attempt.expiresAt && now.getTime() > attempt.expiresAt.getTime()) {
        throw new ValidationError("Assessment time limit has expired");
      }

      const questionScores: Record<string, number> = {};
      let earnedPoints = 0;
      let totalPoints = 0;
      let hasManualQuestions = false;

      for (const q of assessment.questions) {
        totalPoints += q.points;
        const submitted = (input.answers[q.id] ?? "").trim();
        if (q.questionType === "SHORT_ANSWER") {
          hasManualQuestions = true;
          questionScores[q.id] = 0;
        } else {
          const expected = (q.correctAnswer ?? "").trim().toLowerCase();
          const pts = submitted.toLowerCase() === expected ? q.points : 0;
          questionScores[q.id] = pts;
          earnedPoints += pts;
        }
      }

      const scorePercent = totalPoints > 0 ? Math.round((earnedPoints / totalPoints) * 100) : 0;
      const status = hasManualQuestions ? "SUBMITTED_PENDING_GRADE" : "GRADED";
      const passed = !hasManualQuestions && scorePercent >= assessment.passScorePercent;

      const updated = await stores.assessments.updateAttempt(tenantId, attempt.id, {
        status,
        answers: input.answers,
        questionScores,
        earnedPoints,
        totalPoints,
        scorePercent,
        passed,
        submittedAt: now,
        ...(status === "GRADED" ? { gradedAt: now } : {}),
      });

      const tenant = request.tenantCtx!.tenant;
      if (status === "GRADED") {
        await stores.notifications.create({
          tenantId,
          userId,
          type: "ASSESSMENT_GRADED",
          title: `Assessment Graded: ${assessment.title}`,
          body: `You scored ${scorePercent}% (${earnedPoints}/${totalPoints}) — ${passed ? "Passed" : "Did not pass"}.`,
          metadata: { assessmentId: assessment.id, attemptId: attempt.id, scorePercent, passed },
        });
        await notifyLinkedGuardians(stores, emailService, env, {
          tenantId,
          tenantName: tenant.name,
          tenantSlug: tenant.slug,
          childUserId: userId,
          childFullName: request.auth!.fullName,
          type: "ASSESSMENT_GRADED",
          title: `${request.auth!.fullName} completed ${assessment.title}`,
          body: `${request.auth!.fullName} scored ${scorePercent}% (${earnedPoints}/${totalPoints}) on "${assessment.title}" — ${passed ? "Passed" : "Did not pass"}.`,
          metadata: { assessmentId: assessment.id, attemptId: attempt.id, scorePercent, passed },
        });
      } else {
        await stores.notifications.create({
          tenantId,
          userId,
          type: "ASSESSMENT_PENDING_GRADE",
          title: `Submitted: ${assessment.title}`,
          body: "Your short-answer responses have been submitted for teacher grading.",
          metadata: { assessmentId: assessment.id, attemptId: attempt.id },
        });
        await notifyLinkedGuardians(stores, emailService, env, {
          tenantId,
          tenantName: tenant.name,
          tenantSlug: tenant.slug,
          childUserId: userId,
          childFullName: request.auth!.fullName,
          type: "ASSESSMENT_PENDING_GRADE",
          title: `${request.auth!.fullName} submitted ${assessment.title}`,
          body: `${request.auth!.fullName} submitted "${assessment.title}" for teacher grading.`,
          metadata: { assessmentId: assessment.id, attemptId: attempt.id },
        });
      }

      return reply.send(ok(toAttemptView(updated)));
    },
  );

  // --- List Attempts ---

  app.get(
    "/assessments/:assessmentId/attempts",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.TENANT_READ)] },
    async (request, reply) => {
      const tenantId = request.tenantCtx!.tenant.id;
      const params = z.object({ assessmentId: z.string().uuid() }).parse(request.params);
      const assessment = await stores.assessments.findAssessmentByIdForTenant(
        tenantId,
        params.assessmentId,
      );
      if (!assessment) throw new NotFoundError("Assessment not found");

      const staff = await isCourseStaff(request, stores, assessment.courseId, false);
      const attempts = await stores.assessments.listAttemptsForAssessment(
        tenantId,
        assessment.id,
        staff ? undefined : request.auth!.userId,
      );
      return reply.send(ok(attempts.map(toAttemptView)));
    },
  );

  // --- Teacher / Admin Manual Grading ---

  app.post(
    "/assessments/:assessmentId/attempts/:attemptId/grade",
    { preHandler: editCoursePre },
    async (request, reply) => {
      const tenantId = request.tenantCtx!.tenant.id;
      const params = z
        .object({ assessmentId: z.string().uuid(), attemptId: z.string().uuid() })
        .parse(request.params);
      const input = gradeAttemptSchema.parse(request.body);

      const assessment = await stores.assessments.findAssessmentByIdForTenant(
        tenantId,
        params.assessmentId,
      );
      if (!assessment) throw new NotFoundError("Assessment not found");

      const canEdit = await isCourseStaff(request, stores, assessment.courseId, true);
      if (!canEdit) {
        throw new ForbiddenError("You are not assigned to grade attempts for this course");
      }

      const attempt = await stores.assessments.findAttemptByIdForTenant(tenantId, params.attemptId);
      if (!attempt || attempt.assessmentId !== assessment.id) {
        throw new NotFoundError("Assessment attempt not found");
      }
      if (attempt.status === "IN_PROGRESS") {
        throw new ValidationError("Cannot grade an attempt that has not been submitted yet");
      }

      const mergedScores: Record<string, number> = { ...attempt.questionScores };
      let earnedPoints = 0;
      let totalPoints = 0;

      for (const q of assessment.questions) {
        totalPoints += q.points;
        if (input.questionScores[q.id] !== undefined) {
          const pts = input.questionScores[q.id]!;
          if (pts > q.points) {
            throw new ValidationError(`Score for question ${q.id} cannot exceed ${q.points} points`);
          }
          mergedScores[q.id] = pts;
        }
        earnedPoints += mergedScores[q.id] ?? 0;
      }

      const scorePercent = totalPoints > 0 ? Math.round((earnedPoints / totalPoints) * 100) : 0;
      const passed = scorePercent >= assessment.passScorePercent;
      const now = new Date();

      const graded = await stores.assessments.updateAttempt(tenantId, attempt.id, {
        status: "GRADED",
        questionScores: mergedScores,
        earnedPoints,
        totalPoints,
        scorePercent,
        passed,
        feedback: input.feedback ?? null,
        gradedByUserId: request.auth!.userId,
        gradedAt: now,
      });

      await stores.notifications.create({
        tenantId,
        userId: attempt.userId,
        type: "ASSESSMENT_GRADED",
        title: `Graded: ${assessment.title}`,
        body: `Your submission was graded: ${scorePercent}% (${earnedPoints}/${totalPoints}) — ${passed ? "Passed" : "Did not pass"}.`,
        metadata: { assessmentId: assessment.id, attemptId: attempt.id, scorePercent, passed },
      });

      const tenant = request.tenantCtx!.tenant;
      await notifyLinkedGuardians(stores, emailService, env, {
        tenantId,
        tenantName: tenant.name,
        tenantSlug: tenant.slug,
        childUserId: attempt.userId,
        childFullName: attempt.userFullName,
        type: "ASSESSMENT_GRADED",
        title: `Grade Posted for ${attempt.userFullName}: ${assessment.title}`,
        body: `${attempt.userFullName} scored ${scorePercent}% (${earnedPoints}/${totalPoints}) on "${assessment.title}" — ${passed ? "Passed" : "Did not pass"}.${
          input.feedback ? ` Teacher feedback: ${input.feedback}` : ""
        }`,
        metadata: { assessmentId: assessment.id, attemptId: attempt.id, scorePercent, passed },
      });

      await stores.audit.append({
        tenantId,
        actorUserId: request.auth!.userId,
        action: "assessments.attempt_graded",
        resourceType: "assessment_attempt",
        resourceId: attempt.id,
        metadata: { assessmentId: assessment.id, scorePercent, passed },
        ipAddress: request.ip,
      });

      return reply.send(ok(toAttemptView(graded)));
    },
  );

  // --- Verifiable Certificates (Claim, List, Public Verify) ---

  app.post(
    "/learning/courses/:courseId/certificate",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.TENANT_READ)] },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      const userId = request.auth!.userId;
      const params = z.object({ courseId: z.string().uuid() }).parse(request.params);

      const course = await stores.courses.findByIdForTenant(tenantCtx.tenant.id, params.courseId);
      if (!course) throw new NotFoundError("Course not found");

      const activeEnr = await findActiveCourseEnrolment(
        stores,
        tenantCtx.tenant.id,
        userId,
        course.id,
      );
      if (!activeEnr) {
        throw new AppError(
          403,
          ERROR_CODES.ENTITLEMENT_REQUIRED,
          "An active course enrolment is required to claim a certificate",
        );
      }

      // 1. Verify 100% of published lessons completed
      const [modules, lessons, progressRows] = await Promise.all([
        stores.courses.listModulesForCourse(tenantCtx.tenant.id, course.id),
        stores.courses.listLessonsForCourse(tenantCtx.tenant.id, course.id),
        stores.learning.listProgressForUserInCourse(tenantCtx.tenant.id, userId, course.id),
      ]);
      const pubModIds = new Set(modules.filter((m) => m.isPublished).map((m) => m.id));
      const requiredLessons = lessons.filter((l) => pubModIds.has(l.moduleId));
      if (requiredLessons.length === 0) {
        throw new ValidationError("Course has no published lessons");
      }
      const completedLessonIds = new Set(
        progressRows.filter((p) => p.status === "COMPLETED").map((p) => p.lessonId),
      );
      const missingLessons = requiredLessons.filter((l) => !completedLessonIds.has(l.id));
      if (missingLessons.length > 0) {
        throw new ValidationError(
          `Complete all ${requiredLessons.length} lessons before claiming a certificate (${missingLessons.length} remaining)`,
        );
      }

      // 2. Verify all published assessments for this course are passed
      const courseAssessments = (
        await stores.assessments.listAssessmentsForCourse(tenantCtx.tenant.id, course.id)
      ).filter((a) => a.isPublished);

      for (const a of courseAssessments) {
        const userAttempts = await stores.assessments.listAttemptsForAssessment(
          tenantCtx.tenant.id,
          a.id,
          userId,
        );
        const passed = userAttempts.some((att) => att.status === "GRADED" && att.passed);
        if (!passed) {
          throw new ValidationError(
            `Pass required assessment "${a.title}" before claiming a certificate`,
          );
        }
      }

      const cert = await stores.assessments.issueCertificate({
        tenantId: tenantCtx.tenant.id,
        userId,
        courseId: course.id,
        entitlementId: activeEnr.entitlementId,
        certificateCode: generateCertificateCode(tenantCtx.tenant.slug),
      });

      await stores.notifications.create({
        tenantId: tenantCtx.tenant.id,
        userId,
        type: "CERTIFICATE_ISSUED",
        title: `Certificate Issued: ${course.title}`,
        body: `Verification code: ${cert.certificateCode}`,
        metadata: { certificateCode: cert.certificateCode, courseId: course.id },
      });

      await notifyLinkedGuardians(stores, emailService, env, {
        tenantId: tenantCtx.tenant.id,
        tenantName: tenantCtx.tenant.name,
        tenantSlug: tenantCtx.tenant.slug,
        childUserId: userId,
        childFullName: request.auth!.fullName,
        type: "CERTIFICATE_ISSUED",
        title: `${request.auth!.fullName} Earned a Certificate`,
        body: `${request.auth!.fullName} earned a verified certificate for "${course.title}" (Code: ${cert.certificateCode}).`,
        metadata: { certificateCode: cert.certificateCode, courseId: course.id },
      });

      await stores.audit.append({
        tenantId: tenantCtx.tenant.id,
        actorUserId: userId,
        action: "certificates.issued",
        resourceType: "certificate",
        resourceId: cert.id,
        metadata: { courseId: course.id, certificateCode: cert.certificateCode },
        ipAddress: request.ip,
      });

      return reply.status(201).send(ok(toCertificateView(cert)));
    },
  );

  app.get(
    "/certificates/mine",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.TENANT_READ)] },
    async (request, reply) => {
      const certs = await stores.assessments.listCertificatesForTenant(
        request.tenantCtx!.tenant.id,
        request.auth!.userId,
      );
      return reply.send(ok(certs.map(toCertificateView)));
    },
  );

  app.get(
    "/certificates",
    {
      preHandler: [
        resolveTenant as never,
        requireAnyPermission([PERMISSIONS.COURSES_READ_ALL, PERMISSIONS.AUDIT_TENANT_READ]),
      ],
    },
    async (request, reply) => {
      const certs = await stores.assessments.listCertificatesForTenant(
        request.tenantCtx!.tenant.id,
      );
      return reply.send(ok(certs.map(toCertificateView)));
    },
  );

  // Public certificate verification endpoint (no auth required)
  app.get("/certificates/verify/:code", async (request, reply) => {
    const params = z.object({ code: z.string().min(6).max(64) }).parse(request.params);
    const cert = await stores.assessments.findCertificateByCode(params.code);
    if (!cert) {
      throw new NotFoundError("Certificate code not found");
    }

    const view: PublicCertificateVerificationView = {
      valid: cert.status === "ISSUED",
      certificateCode: cert.certificateCode,
      status: cert.status,
      recipientName: cert.userFullName,
      courseTitle: cert.courseTitle,
      institutionName: cert.tenantName,
      issuedAt: cert.issuedAt.toISOString(),
      revokedAt: cert.revokedAt ? cert.revokedAt.toISOString() : null,
      revokedReason: cert.revokedReason,
    };

    return reply.send(ok(view));
  });
}
