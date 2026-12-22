import { beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../server/src/app.js";
import { hashPassword, verifyMediaToken } from "../../server/src/core/crypto.js";
import { loadEnv } from "../../server/src/core/env.js";
import { createInMemoryStores } from "../../server/src/repositories/memory/in-memory-stores.js";

describe("Phase 5 Student Learning Experience & Guardian Oversight", () => {
  const env = loadEnv({
    MEDIA_SIGNING_SECRET: "phase5-test-media-signing-secret-32chars",
  });
  let app: Awaited<ReturnType<typeof buildApp>>;
  let stores: ReturnType<typeof createInMemoryStores>;

  beforeEach(async () => {
    stores = createInMemoryStores();
    app = await buildApp({ stores, env });
  });

  async function registerUser(email: string, fullName: string) {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: { email, password: "StrongPassword123!", fullName },
    });
    expect(res.statusCode).toBe(201);
    return res.json() as {
      success: true;
      data: { user: { id: string; email: string }; accessToken: string };
    };
  }

  async function createTenant(ownerToken: string, name: string, slug: string) {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/tenants",
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { name, slug },
    });
    expect(res.statusCode).toBe(201);
    return res.json().data as { id: string; slug: string };
  }

  async function inviteAndAccept(
    ownerToken: string,
    tenantId: string,
    email: string,
    memberToken: string,
    roles: string[],
  ) {
    const inv = await app.inject({
      method: "POST",
      url: "/api/v1/users/invitations",
      headers: { authorization: `Bearer ${ownerToken}`, "x-tenant-id": tenantId },
      payload: { email, roles },
    });
    expect(inv.statusCode).toBe(201);

    const accept = await app.inject({
      method: "POST",
      url: "/api/v1/users/invitations/accept",
      headers: { authorization: `Bearer ${memberToken}` },
      payload: { token: inv.json().data.token },
    });
    expect(accept.statusCode).toBe(200);
  }

  async function setupPublishedCourseWithPackage(ownerToken: string, tenantId: string) {
    const headers = { authorization: `Bearer ${ownerToken}`, "x-tenant-id": tenantId };
    const cRes = await app.inject({
      method: "POST",
      url: "/api/v1/courses",
      headers,
      payload: { title: "WAEC Further Maths", slug: "waec-fmaths", category: "WAEC" },
    });
    const courseId = cRes.json().data.id as string;

    const mRes = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseId}/modules`,
      headers,
      payload: { title: "Module 1: Calculus" },
    });
    const moduleId = mRes.json().data.id as string;

    const l1Res = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseId}/modules/${moduleId}/lessons`,
      headers,
      payload: {
        title: "Limits Intro (Free Preview)",
        contentType: "VIDEO",
        durationMinutes: 10,
        isFreePreview: true,
        bodyMarkdown: "# Welcome to Limits",
        videoProvider: "CLOUDFLARE_STREAM",
        streamVideoUid: "cf-uid-limits-01",
      },
    });
    const lesson1Id = l1Res.json().data.id as string;

    const l2Res = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseId}/modules/${moduleId}/lessons`,
      headers,
      payload: {
        title: "Differentiation Mastery (Paid)",
        contentType: "VIDEO",
        durationMinutes: 20,
        isFreePreview: false,
        bodyMarkdown: "# Secret Paid Notes",
        videoProvider: "CLOUDFLARE_STREAM",
        streamVideoUid: "cf-uid-diff-02",
      },
    });
    const lesson2Id = l2Res.json().data.id as string;

    await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseId}/lessons/${lesson2Id}/attachments`,
      headers,
      payload: {
        title: "Differentiation Worksheet",
        fileName: "diff-sheet.pdf",
        mimeType: "application/pdf",
        sizeBytes: 120_000,
      },
    });

    const pub = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseId}/status`,
      headers,
      payload: { status: "PUBLISHED" },
    });
    expect(pub.statusCode).toBe(200);

    const pkgRes = await app.inject({
      method: "POST",
      url: "/api/v1/packages",
      headers,
      payload: {
        name: "Further Maths 30d",
        slug: "fmaths-30d",
        priceKobo: 1_200_000,
        accessMode: "ROLLING_DAYS",
        durationDays: 30,
        courseIds: [courseId],
      },
    });
    expect(pkgRes.statusCode).toBe(201);

    return {
      courseId,
      moduleId,
      lesson1Id,
      lesson2Id,
      packageId: pkgRes.json().data.id as string,
    };
  }

  it("gates paid lessons behind active entitlements while permitting free preview playback and hiding drafts", async () => {
    const owner = await registerUser("owner-l1@edu.ng", "L1 Owner");
    const student = await registerUser("student-l1@edu.ng", "L1 Student");
    const tenant = await createTenant(owner.data.accessToken, "Ikeja STEM", "ikeja-stem");

    await inviteAndAccept(owner.data.accessToken, tenant.id, "student-l1@edu.ng", student.data.accessToken, ["STUDENT"]);
    const ownerHeaders = { authorization: `Bearer ${owner.data.accessToken}`, "x-tenant-id": tenant.id };
    const studentHeaders = { authorization: `Bearer ${student.data.accessToken}`, "x-tenant-id": tenant.id };

    const { courseId, lesson1Id, lesson2Id } = await setupPublishedCourseWithPackage(
      owner.data.accessToken,
      tenant.id,
    );

    // Draft course must be hidden from learners (404)
    const draftRes = await app.inject({
      method: "POST",
      url: "/api/v1/courses",
      headers: ownerHeaders,
      payload: { title: "Secret Draft", slug: "secret-draft" },
    });
    const draftRead = await app.inject({
      method: "GET",
      url: `/api/v1/learning/courses/${draftRes.json().data.id}`,
      headers: studentHeaders,
    });
    expect(draftRead.statusCode).toBe(404);

    // Unenrolled student sees free preview unlocked and paid lesson locked (body hidden)
    const outline = await app.inject({
      method: "GET",
      url: `/api/v1/learning/courses/${courseId}`,
      headers: studentHeaders,
    });
    expect(outline.statusCode).toBe(200);
    const data = outline.json().data;
    expect(data.hasActiveAccess).toBe(false);
    expect(data.accessSource).toBe("PREVIEW_ONLY");
    expect(data.modules[0].lessons[0].locked).toBe(false);
    expect(data.modules[0].lessons[0].bodyMarkdown).toBe("# Welcome to Limits");
    expect(data.modules[0].lessons[1].locked).toBe(true);
    expect(data.modules[0].lessons[1].bodyMarkdown).toBeNull();

    // Free preview lesson issues valid HMAC-signed playback token
    const previewPlay = await app.inject({
      method: "POST",
      url: `/api/v1/learning/courses/${courseId}/lessons/${lesson1Id}/playback`,
      headers: studentHeaders,
    });
    expect(previewPlay.statusCode).toBe(200);
    const pb = previewPlay.json().data;
    expect(pb.signedToken).toBeTruthy();
    expect(pb.playbackUrl).toContain("cf-uid-limits-01");
    const verified = verifyMediaToken(pb.signedToken, env.MEDIA_SIGNING_SECRET);
    expect(verified?.tenantId).toBe(tenant.id);
    expect(verified?.userId).toBe(student.data.user.id);
    expect(verified?.resourceKey).toBe("cf-uid-limits-01");

    // Paid lesson playback & progress tracking blocked with 403 ENTITLEMENT_REQUIRED
    const blockedPlay = await app.inject({
      method: "POST",
      url: `/api/v1/learning/courses/${courseId}/lessons/${lesson2Id}/playback`,
      headers: studentHeaders,
    });
    expect(blockedPlay.statusCode).toBe(403);
    expect(blockedPlay.json().error.code).toBe("ENTITLEMENT_REQUIRED");

    const blockedProg = await app.inject({
      method: "PUT",
      url: `/api/v1/learning/courses/${courseId}/lessons/${lesson1Id}/progress`,
      headers: studentHeaders,
      payload: { completed: true },
    });
    expect(blockedProg.statusCode).toBe(403);
    expect(blockedProg.json().error.code).toBe("ENTITLEMENT_REQUIRED");
  });

  it("tracks progress, allows paid continuity during SOFT_FROZEN, and immediately locks out on refund", async () => {
    await stores.users.createUser({
      email: "super-p5@edu.local",
      passwordHash: hashPassword("StrongPassword123!"),
      fullName: "Super Admin P5",
      isMinor: false,
      platformRoles: ["SUPER_ADMIN"],
    });
    const superLogin = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: "super-p5@edu.local", password: "StrongPassword123!" },
    });
    const superToken = superLogin.json().data.accessToken as string;

    const owner = await registerUser("owner-l2@edu.ng", "L2 Owner");
    const student = await registerUser("student-l2@edu.ng", "L2 Student");
    const tenant = await createTenant(owner.data.accessToken, "Lekki Academy", "lekki-acad");

    await inviteAndAccept(owner.data.accessToken, tenant.id, "student-l2@edu.ng", student.data.accessToken, ["STUDENT"]);
    const ownerHeaders = { authorization: `Bearer ${owner.data.accessToken}`, "x-tenant-id": tenant.id };
    const studentHeaders = { authorization: `Bearer ${student.data.accessToken}`, "x-tenant-id": tenant.id };

    const { courseId, lesson1Id, lesson2Id, packageId } = await setupPublishedCourseWithPackage(
      owner.data.accessToken,
      tenant.id,
    );

    // Enroll student via offline payment approval
    const offPay = await app.inject({
      method: "POST",
      url: "/api/v1/payments/offline",
      headers: studentHeaders,
      payload: { packageId, method: "OFFLINE_BANK_TRANSFER", externalReference: "LEKKI-777" },
    });
    const paymentId = offPay.json().data.id as string;
    await app.inject({
      method: "POST",
      url: `/api/v1/payments/${paymentId}/approve`,
      headers: ownerHeaders,
      payload: {},
    });

    // Paid lesson playback unlocks with signed R2 attachment URL
    const paidPlay = await app.inject({
      method: "POST",
      url: `/api/v1/learning/courses/${courseId}/lessons/${lesson2Id}/playback`,
      headers: studentHeaders,
    });
    expect(paidPlay.statusCode).toBe(200);
    expect(paidPlay.json().data.bodyMarkdown).toBe("# Secret Paid Notes");
    expect(paidPlay.json().data.attachments).toHaveLength(1);
    expect(paidPlay.json().data.attachments[0].downloadUrl).toContain("token=");

    // Record completion on Lesson 1 -> 50% course completion
    const prog1 = await app.inject({
      method: "PUT",
      url: `/api/v1/learning/courses/${courseId}/lessons/${lesson1Id}/progress`,
      headers: studentHeaders,
      payload: { completed: true, watchedSeconds: 600, lastPositionSeconds: 600 },
    });
    expect(prog1.statusCode).toBe(200);
    expect(prog1.json().data.courseSummary.completionPercent).toBe(50);

    // Dashboard shows 1 active enrolment, 50% progress, nextLessonId = lesson2Id
    const dash = await app.inject({
      method: "GET",
      url: "/api/v1/learning/dashboard",
      headers: studentHeaders,
    });
    expect(dash.statusCode).toBe(200);
    expect(dash.json().data.summary.activeEnrolments).toBe(1);
    expect(dash.json().data.summary.totalWatchMinutes).toBe(10);
    expect(dash.json().data.enrolledCourses[0].nextLessonId).toBe(lesson2Id);

    // Put tenant into SOFT_FROZEN -> paid student MUST still play & finish Lesson 2!
    await app.inject({
      method: "POST",
      url: `/api/v1/tenants/${tenant.id}/status`,
      headers: { authorization: `Bearer ${superToken}` },
      payload: { status: "SOFT_FROZEN", reason: "SaaS billing grace period" },
    });

    const prog2Frozen = await app.inject({
      method: "PUT",
      url: `/api/v1/learning/courses/${courseId}/lessons/${lesson2Id}/progress`,
      headers: studentHeaders,
      payload: { completed: true, watchedSeconds: 1200 },
    });
    expect(prog2Frozen.statusCode).toBe(200);
    expect(prog2Frozen.json().data.courseSummary.completionPercent).toBe(100);

    // Refund payment -> immediate lockout from paid lesson playback & progress
    await app.inject({
      method: "POST",
      url: `/api/v1/payments/${paymentId}/refund`,
      headers: ownerHeaders,
      payload: { reason: "Refund issued" },
    });

    const lockedAfterRefund = await app.inject({
      method: "POST",
      url: `/api/v1/learning/courses/${courseId}/lessons/${lesson2Id}/playback`,
      headers: studentHeaders,
    });
    expect(lockedAfterRefund.statusCode).toBe(403);
    expect(lockedAfterRefund.json().error.code).toBe("ENTITLEMENT_REQUIRED");
  });

  it("enforces strict linked-child isolation in the Parent / Guardian oversight portal", async () => {
    const owner = await registerUser("owner-g@edu.ng", "Guardian Owner");
    const parent = await registerUser("parent-g@edu.ng", "Parent One");
    const child1 = await registerUser("child1-g@edu.ng", "Linked Child");
    const child2 = await registerUser("child2-g@edu.ng", "Unlinked Child");

    const tenant = await createTenant(owner.data.accessToken, "Yaba Scholars", "yaba-scholars");
    const ownerHeaders = { authorization: `Bearer ${owner.data.accessToken}`, "x-tenant-id": tenant.id };
    const parentHeaders = { authorization: `Bearer ${parent.data.accessToken}`, "x-tenant-id": tenant.id };
    const child1Headers = { authorization: `Bearer ${child1.data.accessToken}`, "x-tenant-id": tenant.id };

    await inviteAndAccept(owner.data.accessToken, tenant.id, "parent-g@edu.ng", parent.data.accessToken, ["PARENT_GUARDIAN"]);
    await inviteAndAccept(owner.data.accessToken, tenant.id, "child1-g@edu.ng", child1.data.accessToken, ["STUDENT"]);
    await inviteAndAccept(owner.data.accessToken, tenant.id, "child2-g@edu.ng", child2.data.accessToken, ["STUDENT"]);

    const { courseId, lesson1Id, packageId } = await setupPublishedCourseWithPackage(
      owner.data.accessToken,
      tenant.id,
    );

    // Link parent ONLY to child1
    const linkRes = await app.inject({
      method: "POST",
      url: "/api/v1/users/guardian-links",
      headers: ownerHeaders,
      payload: {
        guardianUserId: parent.data.user.id,
        childUserId: child1.data.user.id,
        relationship: "PARENT",
        consentGranted: true,
      },
    });
    expect(linkRes.statusCode).toBe(201);
    const linkId = linkRes.json().data.id as string;

    // Parent purchases package on behalf of linked child1 and owner approves
    const parentOffline = await app.inject({
      method: "POST",
      url: "/api/v1/payments/offline",
      headers: parentHeaders,
      payload: {
        packageId,
        studentUserId: child1.data.user.id,
        method: "OFFLINE_BANK_TRANSFER",
        externalReference: "PARENT-PAY-01",
      },
    });
    expect(parentOffline.statusCode).toBe(201);
    await app.inject({
      method: "POST",
      url: `/api/v1/payments/${parentOffline.json().data.id}/approve`,
      headers: ownerHeaders,
      payload: {},
    });

    // Child1 completes Lesson 1
    await app.inject({
      method: "PUT",
      url: `/api/v1/learning/courses/${courseId}/lessons/${lesson1Id}/progress`,
      headers: child1Headers,
      payload: { completed: true, watchedSeconds: 900 },
    });

    // Parent views Child1 overview -> 200 with accurate stats & recent activity
    const child1Overview = await app.inject({
      method: "GET",
      url: `/api/v1/learning/guardian/children/${child1.data.user.id}/overview`,
      headers: parentHeaders,
    });
    expect(child1Overview.statusCode).toBe(200);
    const ov = child1Overview.json().data;
    expect(ov.child.email).toBe("child1-g@edu.ng");
    expect(ov.summary.activeEntitlements).toBe(1);
    expect(ov.summary.totalLessonsCompleted).toBe(1);
    expect(ov.summary.totalWatchMinutes).toBe(15);
    expect(ov.courses[0].completionPercent).toBe(50);
    expect(ov.recentActivity).toHaveLength(1);

    // Parent attempts to view unlinked Child2 -> 403 + security audit entry
    const unlinkedAttempt = await app.inject({
      method: "GET",
      url: `/api/v1/learning/guardian/children/${child2.data.user.id}/overview`,
      headers: parentHeaders,
    });
    expect(unlinkedAttempt.statusCode).toBe(403);

    const auditRes = await app.inject({
      method: "GET",
      url: "/api/v1/audit-logs?action=security.guardian_unlinked_access_blocked",
      headers: ownerHeaders,
    });
    expect(auditRes.json().data).toHaveLength(1);

    // Revoking link immediately blocks Parent from Child1 overview
    await app.inject({
      method: "DELETE",
      url: `/api/v1/users/guardian-links/${linkId}`,
      headers: ownerHeaders,
    });
    const afterRevoke = await app.inject({
      method: "GET",
      url: `/api/v1/learning/guardian/children/${child1.data.user.id}/overview`,
      headers: parentHeaders,
    });
    expect(afterRevoke.statusCode).toBe(403);
  });

  it("exposes full child performance (grades, teacher feedback, certificates, payments, timeline) and dispatches automatic parent alerts", async () => {
    const owner = await registerUser("owner-gp@edu.ng", "GP Owner");
    const parent = await registerUser("parent-gp@edu.ng", "Mrs. Adebayo");
    const child = await registerUser("child-gp@edu.ng", "Tunde Adebayo");
    const otherParent = await registerUser("other-parent-gp@edu.ng", "Other Parent");

    const tenant = await createTenant(owner.data.accessToken, "Victoria Academy", "victoria-acad");
    const ownerHeaders = { authorization: `Bearer ${owner.data.accessToken}`, "x-tenant-id": tenant.id };
    const parentHeaders = { authorization: `Bearer ${parent.data.accessToken}`, "x-tenant-id": tenant.id };
    const otherParentHeaders = { authorization: `Bearer ${otherParent.data.accessToken}`, "x-tenant-id": tenant.id };
    const childHeaders = { authorization: `Bearer ${child.data.accessToken}`, "x-tenant-id": tenant.id };

    await inviteAndAccept(owner.data.accessToken, tenant.id, "parent-gp@edu.ng", parent.data.accessToken, ["PARENT_GUARDIAN"]);
    await inviteAndAccept(owner.data.accessToken, tenant.id, "other-parent-gp@edu.ng", otherParent.data.accessToken, ["PARENT_GUARDIAN"]);
    await inviteAndAccept(owner.data.accessToken, tenant.id, "child-gp@edu.ng", child.data.accessToken, ["STUDENT"]);

    const { courseId, lesson1Id, lesson2Id, packageId } = await setupPublishedCourseWithPackage(
      owner.data.accessToken,
      tenant.id,
    );

    // Link parent to child
    const linkRes = await app.inject({
      method: "POST",
      url: "/api/v1/users/guardian-links",
      headers: ownerHeaders,
      payload: {
        guardianUserId: parent.data.user.id,
        childUserId: child.data.user.id,
        relationship: "PARENT",
        consentGranted: true,
      },
    });
    expect(linkRes.statusCode).toBe(201);

    // Enroll child via approved offline payment
    const payRes = await app.inject({
      method: "POST",
      url: "/api/v1/payments/offline",
      headers: parentHeaders,
      payload: {
        packageId,
        studentUserId: child.data.user.id,
        method: "OFFLINE_BANK_TRANSFER",
        externalReference: "VIC-PAY-99",
      },
    });
    expect(payRes.statusCode).toBe(201);
    await app.inject({
      method: "POST",
      url: `/api/v1/payments/${payRes.json().data.id}/approve`,
      headers: ownerHeaders,
      payload: {},
    });

    // Create published quiz (MCQ + SHORT_ANSWER) so we test both submission & manual grading alerts
    const quizRes = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseId}/assessments`,
      headers: ownerHeaders,
      payload: {
        title: "Midterm Calculus Exam",
        kind: "EXAM",
        passScorePercent: 70,
        isPublished: true,
        questions: [
          {
            questionType: "MCQ",
            prompt: "Derivative of x^2?",
            options: ["2x", "x", "x^3"],
            correctAnswer: "2x",
            points: 50,
          },
          {
            questionType: "SHORT_ANSWER",
            prompt: "Explain the chain rule briefly.",
            options: [],
            points: 50,
          },
        ],
      },
    });
    expect(quizRes.statusCode).toBe(201);
    const assessment = quizRes.json().data;
    const mcqId = assessment.questions[0].id as string;
    const shortId = assessment.questions[1].id as string;

    // Child completes BOTH lessons (triggers 100% course completion alert to parent)
    await app.inject({
      method: "PUT",
      url: `/api/v1/learning/courses/${courseId}/lessons/${lesson1Id}/progress`,
      headers: childHeaders,
      payload: { completed: true, watchedSeconds: 600 },
    });
    await app.inject({
      method: "PUT",
      url: `/api/v1/learning/courses/${courseId}/lessons/${lesson2Id}/progress`,
      headers: childHeaders,
      payload: { completed: true, watchedSeconds: 1200 },
    });

    // Child starts & submits exam
    const startRes = await app.inject({
      method: "POST",
      url: `/api/v1/assessments/${assessment.id}/attempts`,
      headers: childHeaders,
    });
    expect(startRes.statusCode).toBe(201);
    const attemptId = startRes.json().data.attempt.id as string;

    const submitRes = await app.inject({
      method: "POST",
      url: `/api/v1/assessments/${assessment.id}/attempts/${attemptId}/submit`,
      headers: childHeaders,
      payload: {
        answers: {
          [mcqId]: "2x",
          [shortId]: "Multiply outer derivative by inner derivative.",
        },
      },
    });
    expect(submitRes.statusCode).toBe(200);

    // Teacher grades short answer -> 90% with encouraging feedback
    const gradeRes = await app.inject({
      method: "POST",
      url: `/api/v1/assessments/${assessment.id}/attempts/${attemptId}/grade`,
      headers: ownerHeaders,
      payload: {
        questionScores: { [shortId]: 40 },
        feedback: "Excellent clarity on the chain rule!",
      },
    });
    expect(gradeRes.statusCode).toBe(200);

    // Child claims verifiable certificate
    const certRes = await app.inject({
      method: "POST",
      url: `/api/v1/learning/courses/${courseId}/certificate`,
      headers: childHeaders,
    });
    expect(certRes.statusCode).toBe(201);
    const certCode = certRes.json().data.certificateCode as string;

    // Parent inspects comprehensive Guardian Overview
    const overviewRes = await app.inject({
      method: "GET",
      url: `/api/v1/learning/guardian/children/${child.data.user.id}/overview`,
      headers: parentHeaders,
    });
    expect(overviewRes.statusCode).toBe(200);
    const ov = overviewRes.json().data;

    expect(ov.summary.averageScorePercent).toBe(90);
    expect(ov.summary.passRatePercent).toBe(100);
    expect(ov.summary.certificatesEarned).toBe(1);
    expect(ov.summary.lastActiveAt).toBeTruthy();

    expect(ov.performance.averageScorePercent).toBe(90);
    expect(ov.performance.highestScorePercent).toBe(90);
    expect(ov.performance.lowestScorePercent).toBe(90);
    expect(ov.performance.passedAttempts).toBe(1);
    expect(ov.performance.gradedAttempts).toBe(1);
    expect(ov.performance.performanceBand).toBe("EXCELLENT");

    expect(ov.assessments).toHaveLength(1);
    expect(ov.assessments[0].assessmentTitle).toBe("Midterm Calculus Exam");
    expect(ov.assessments[0].scorePercent).toBe(90);
    expect(ov.assessments[0].passed).toBe(true);
    expect(ov.assessments[0].feedback).toBe("Excellent clarity on the chain rule!");

    expect(ov.certificates).toHaveLength(1);
    expect(ov.certificates[0].certificateCode).toBe(certCode);

    expect(ov.payments).toHaveLength(1);
    expect(ov.payments[0].status).toBe("SUCCEEDED");
    expect(ov.payments[0].amountKobo).toBe(1_200_000);

    expect(ov.recentActivity[0].watchedMinutes).toBeGreaterThan(0);
    const categories = new Set(ov.activityTimeline.map((t: { category: string }) => t.category));
    expect(categories.has("LESSON")).toBe(true);
    expect(categories.has("ASSESSMENT")).toBe(true);
    expect(categories.has("CERTIFICATE")).toBe(true);
    expect(categories.has("PAYMENT")).toBe(true);

    // Linked parent received automatic notifications for course completion, exam submission, grade posted, and certificate
    const parentNotifs = await app.inject({
      method: "GET",
      url: "/api/v1/notifications",
      headers: parentHeaders,
    });
    expect(parentNotifs.statusCode).toBe(200);
    const notifTitles = parentNotifs.json().data.items.map((n: { title: string }) => n.title);
    expect(notifTitles.some((t: string) => t.includes("Course Completed"))).toBe(true);
    expect(notifTitles.some((t: string) => t.includes("Grade Posted"))).toBe(true);
    expect(notifTitles.some((t: string) => t.includes("Earned a Certificate"))).toBe(true);

    // Unlinked parent received ZERO notifications for this child
    const otherNotifs = await app.inject({
      method: "GET",
      url: "/api/v1/notifications",
      headers: otherParentHeaders,
    });
    expect(otherNotifs.statusCode).toBe(200);
    expect(otherNotifs.json().data.items).toHaveLength(0);
  });
});
