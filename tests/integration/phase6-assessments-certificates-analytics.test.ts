import { beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../server/src/app.js";
import { computeHmacSha512Hex } from "../../server/src/core/crypto.js";
import { loadEnv } from "../../server/src/core/env.js";
import { createInMemoryStores } from "../../server/src/repositories/memory/in-memory-stores.js";

describe("Phase 6 Assessments, Manual/Auto Grading, Verifiable Certificates, Analytics & Notifications", () => {
  const env = loadEnv({
    PAYSTACK_WEBHOOK_SECRET: "whsec_test_phase6_secret",
    PLATFORM_FEE_BPS: "500",
    MEDIA_SIGNING_SECRET: "phase6-test-media-signing-secret-32chars",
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

  function signPaystack(bodyObj: Record<string, unknown>) {
    const payload = JSON.stringify(bodyObj);
    const signature = computeHmacSha512Hex(payload, env.PAYSTACK_WEBHOOK_SECRET);
    return { payload, signature };
  }

  async function setupCourseAndPackage(ownerToken: string, tenantId: string) {
    const headers = { authorization: `Bearer ${ownerToken}`, "x-tenant-id": tenantId };

    // Configure Paystack subaccount
    await app.inject({
      method: "PATCH",
      url: "/api/v1/tenants/current",
      headers,
      payload: { paystackSubaccountCode: "ACCT_phase6Test01" },
    });

    const cRes = await app.inject({
      method: "POST",
      url: "/api/v1/courses",
      headers,
      payload: { title: "WAEC Chemistry Mastery", slug: "waec-chemistry", category: "WAEC" },
    });
    expect(cRes.statusCode).toBe(201);
    const courseId = cRes.json().data.id as string;

    const mRes = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseId}/modules`,
      headers,
      payload: { title: "Module 1: Stoichiometry" },
    });
    const moduleId = mRes.json().data.id as string;

    const l1Res = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseId}/modules/${moduleId}/lessons`,
      headers,
      payload: {
        title: "Lesson 1: Mole Concept",
        contentType: "ARTICLE",
        durationMinutes: 15,
        isFreePreview: true,
        bodyMarkdown: "# Mole Concept",
      },
    });
    const lesson1Id = l1Res.json().data.id as string;

    const l2Res = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseId}/modules/${moduleId}/lessons`,
      headers,
      payload: {
        title: "Lesson 2: Titration Calculations",
        contentType: "ARTICLE",
        durationMinutes: 20,
        isFreePreview: false,
        bodyMarkdown: "# Titration",
      },
    });
    const lesson2Id = l2Res.json().data.id as string;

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
        name: "WAEC Chemistry 30-Day Pass",
        slug: "waec-chem-30d",
        priceKobo: 1_000_000, // ₦10,000.00
        accessMode: "ROLLING_DAYS",
        durationDays: 30,
        courseIds: [courseId],
        isActive: true,
      },
    });
    expect(pkgRes.statusCode).toBe(201);
    const packageId = pkgRes.json().data.id as string;

    return { courseId, moduleId, lesson1Id, lesson2Id, packageId };
  }

  async function enrolStudentViaOffline(
    ownerToken: string,
    studentToken: string,
    tenantId: string,
    packageId: string,
    externalReference: string,
  ) {
    const submitRes = await app.inject({
      method: "POST",
      url: "/api/v1/payments/offline",
      headers: { authorization: `Bearer ${studentToken}`, "x-tenant-id": tenantId },
      payload: {
        packageId,
        method: "OFFLINE_BANK_TRANSFER",
        externalReference,
      },
    });
    expect(submitRes.statusCode).toBe(201);
    const paymentId = submitRes.json().data.id as string;

    const approveRes = await app.inject({
      method: "POST",
      url: `/api/v1/payments/${paymentId}/approve`,
      headers: { authorization: `Bearer ${ownerToken}`, "x-tenant-id": tenantId },
      payload: {},
    });
    expect(approveRes.statusCode).toBe(200);
    return paymentId;
  }

  it("enforces teacher isolation, redacts answer keys, auto-grades MCQ/TRUE_FALSE, manually grades SHORT_ANSWER, and enforces maxAttempts", async () => {
    const owner = await registerUser("owner-p6a@edu.ng", "Phase6 Owner");
    const assignedTeacher = await registerUser("teacher-a@edu.ng", "Assigned Teacher");
    const otherTeacher = await registerUser("teacher-b@edu.ng", "Unassigned Teacher");
    const student = await registerUser("student-p6a@edu.ng", "Enrolled Student");
    const outsider = await registerUser("outsider-p6a@edu.ng", "Unenrolled Student");

    const tenant = await createTenant(owner.data.accessToken, "Ikeja STEM Academy", "ikeja-stem");
    const ownerHeaders = { authorization: `Bearer ${owner.data.accessToken}`, "x-tenant-id": tenant.id };
    const teacherHeaders = { authorization: `Bearer ${assignedTeacher.data.accessToken}`, "x-tenant-id": tenant.id };
    const otherTeacherHeaders = { authorization: `Bearer ${otherTeacher.data.accessToken}`, "x-tenant-id": tenant.id };
    const studentHeaders = { authorization: `Bearer ${student.data.accessToken}`, "x-tenant-id": tenant.id };
    const outsiderHeaders = { authorization: `Bearer ${outsider.data.accessToken}`, "x-tenant-id": tenant.id };

    await inviteAndAccept(owner.data.accessToken, tenant.id, "teacher-a@edu.ng", assignedTeacher.data.accessToken, ["TEACHER"]);
    await inviteAndAccept(owner.data.accessToken, tenant.id, "teacher-b@edu.ng", otherTeacher.data.accessToken, ["TEACHER"]);
    await inviteAndAccept(owner.data.accessToken, tenant.id, "student-p6a@edu.ng", student.data.accessToken, ["STUDENT"]);
    await inviteAndAccept(owner.data.accessToken, tenant.id, "outsider-p6a@edu.ng", outsider.data.accessToken, ["STUDENT"]);

    const { courseId, packageId } = await setupCourseAndPackage(owner.data.accessToken, tenant.id);

    // Assign only assignedTeacher to this course
    const assignRes = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseId}/assignments`,
      headers: ownerHeaders,
      payload: { userId: assignedTeacher.data.user.id, assignmentRole: "TEACHER" },
    });
    expect(assignRes.statusCode).toBe(201);

    await enrolStudentViaOffline(
      owner.data.accessToken,
      student.data.accessToken,
      tenant.id,
      packageId,
      "OFF-P6-001",
    );

    // Unassigned teacher cannot create assessment on this course
    const forbiddenCreate = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseId}/assessments`,
      headers: otherTeacherHeaders,
      payload: { title: "Unauthorized Quiz", kind: "QUIZ" },
    });
    expect(forbiddenCreate.statusCode).toBe(403);

    // Assigned teacher creates a DRAFT quiz without questions
    const createDraft = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseId}/assessments`,
      headers: teacherHeaders,
      payload: {
        title: "Auto-Graded Stoichiometry Quiz",
        kind: "QUIZ",
        passScorePercent: 70,
        maxAttempts: 2,
        isPublished: false,
      },
    });
    expect(createDraft.statusCode).toBe(201);
    const quizId = createDraft.json().data.id as string;

    // Publishing with 0 questions must fail (400)
    const pubEmpty = await app.inject({
      method: "PATCH",
      url: `/api/v1/courses/${courseId}/assessments/${quizId}`,
      headers: teacherHeaders,
      payload: { isPublished: true },
    });
    expect(pubEmpty.statusCode).toBe(400);

    // Add MCQ and TRUE_FALSE questions
    const q1Res = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseId}/assessments/${quizId}/questions`,
      headers: teacherHeaders,
      payload: {
        questionType: "MCQ",
        prompt: "What is Avogadro's number?",
        options: ["6.02 × 10^23", "3.14 × 10^8", "9.81 m/s^2"],
        correctAnswer: "6.02 × 10^23",
        points: 10,
      },
    });
    expect(q1Res.statusCode).toBe(201);
    const q1Id = q1Res.json().data.id as string;

    const q2Res = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseId}/assessments/${quizId}/questions`,
      headers: teacherHeaders,
      payload: {
        questionType: "TRUE_FALSE",
        prompt: "Water has molar mass ~18 g/mol.",
        correctAnswer: "true",
        points: 10,
      },
    });
    expect(q2Res.statusCode).toBe(201);
    const q2Id = q2Res.json().data.id as string;

    // Draft assessment is still hidden from enrolled student
    const listBeforePub = await app.inject({
      method: "GET",
      url: `/api/v1/courses/${courseId}/assessments`,
      headers: studentHeaders,
    });
    expect(listBeforePub.statusCode).toBe(200);
    expect(listBeforePub.json().data).toHaveLength(0);

    // Unenrolled student is blocked with ENTITLEMENT_REQUIRED
    const outsiderList = await app.inject({
      method: "GET",
      url: `/api/v1/courses/${courseId}/assessments`,
      headers: outsiderHeaders,
    });
    expect(outsiderList.statusCode).toBe(403);
    expect(outsiderList.json().error.code).toBe("ENTITLEMENT_REQUIRED");

    // Publish the quiz
    const pubOk = await app.inject({
      method: "PATCH",
      url: `/api/v1/courses/${courseId}/assessments/${quizId}`,
      headers: teacherHeaders,
      payload: { isPublished: true },
    });
    expect(pubOk.statusCode).toBe(200);

    // Teacher sees answer keys; enrolled student does NOT
    const teacherList = await app.inject({
      method: "GET",
      url: `/api/v1/courses/${courseId}/assessments`,
      headers: teacherHeaders,
    });
    expect(teacherList.json().data[0].questions[0].correctAnswer).toBe("6.02 × 10^23");

    const studentList = await app.inject({
      method: "GET",
      url: `/api/v1/courses/${courseId}/assessments`,
      headers: studentHeaders,
    });
    expect(studentList.statusCode).toBe(200);
    expect(studentList.json().data).toHaveLength(1);
    expect(studentList.json().data[0].questions[0].correctAnswer).toBeUndefined();

    // Attempt 1: student fails (50% < 70%)
    const att1Start = await app.inject({
      method: "POST",
      url: `/api/v1/assessments/${quizId}/attempts`,
      headers: studentHeaders,
      payload: {},
    });
    expect(att1Start.statusCode).toBe(201);
    expect(att1Start.json().data.questions[0].correctAnswer).toBeUndefined();
    const att1Id = att1Start.json().data.attempt.id as string;

    const att1Submit = await app.inject({
      method: "POST",
      url: `/api/v1/assessments/${quizId}/attempts/${att1Id}/submit`,
      headers: studentHeaders,
      payload: {
        answers: {
          [q1Id]: "3.14 × 10^8",
          [q2Id]: "true",
        },
      },
    });
    expect(att1Submit.statusCode).toBe(200);
    expect(att1Submit.json().data.status).toBe("GRADED");
    expect(att1Submit.json().data.scorePercent).toBe(50);
    expect(att1Submit.json().data.passed).toBe(false);

    // Attempt 2: student passes (100%)
    const att2Start = await app.inject({
      method: "POST",
      url: `/api/v1/assessments/${quizId}/attempts`,
      headers: studentHeaders,
      payload: {},
    });
    expect(att2Start.statusCode).toBe(201);
    const att2Id = att2Start.json().data.attempt.id as string;

    const att2Submit = await app.inject({
      method: "POST",
      url: `/api/v1/assessments/${quizId}/attempts/${att2Id}/submit`,
      headers: studentHeaders,
      payload: {
        answers: {
          [q1Id]: "6.02 × 10^23",
          [q2Id]: "true",
        },
      },
    });
    expect(att2Submit.statusCode).toBe(200);
    expect(att2Submit.json().data.status).toBe("GRADED");
    expect(att2Submit.json().data.scorePercent).toBe(100);
    expect(att2Submit.json().data.passed).toBe(true);

    // Attempt 3: blocked by maxAttempts=2 (409)
    const att3Start = await app.inject({
      method: "POST",
      url: `/api/v1/assessments/${quizId}/attempts`,
      headers: studentHeaders,
      payload: {},
    });
    expect(att3Start.statusCode).toBe(409);

    // Mixed assessment with SHORT_ANSWER requiring manual teacher grading
    const mixedCreate = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseId}/assessments`,
      headers: teacherHeaders,
      payload: {
        title: "Titration Lab Assignment",
        kind: "ASSIGNMENT",
        passScorePercent: 60,
        maxAttempts: 2,
        isPublished: true,
        questions: [
          {
            questionType: "TRUE_FALSE",
            prompt: "Phenolphthalein is pink in basic solution.",
            correctAnswer: "true",
            points: 10,
          },
          {
            questionType: "SHORT_ANSWER",
            prompt: "Explain why a burette is rinsed with the titrant before titration.",
            points: 20,
          },
        ],
      },
    });
    expect(mixedCreate.statusCode).toBe(201);
    const assignmentId = mixedCreate.json().data.id as string;
    const tfQId = mixedCreate.json().data.questions[0].id as string;
    const saQId = mixedCreate.json().data.questions[1].id as string;

    const saStart = await app.inject({
      method: "POST",
      url: `/api/v1/assessments/${assignmentId}/attempts`,
      headers: studentHeaders,
      payload: {},
    });
    const saAttemptId = saStart.json().data.attempt.id as string;

    const saSubmit = await app.inject({
      method: "POST",
      url: `/api/v1/assessments/${assignmentId}/attempts/${saAttemptId}/submit`,
      headers: studentHeaders,
      payload: {
        answers: {
          [tfQId]: "true",
          [saQId]: "To prevent dilution of the titrant by residual distilled water.",
        },
      },
    });
    expect(saSubmit.statusCode).toBe(200);
    expect(saSubmit.json().data.status).toBe("SUBMITTED_PENDING_GRADE");
    expect(saSubmit.json().data.passed).toBe(false);

    // Unassigned teacher cannot grade
    const badGradeAuth = await app.inject({
      method: "POST",
      url: `/api/v1/assessments/${assignmentId}/attempts/${saAttemptId}/grade`,
      headers: otherTeacherHeaders,
      payload: { questionScores: { [saQId]: 18 }, feedback: "Nice" },
    });
    expect(badGradeAuth.statusCode).toBe(403);

    // Score exceeding question points is rejected (400)
    const badGradeScore = await app.inject({
      method: "POST",
      url: `/api/v1/assessments/${assignmentId}/attempts/${saAttemptId}/grade`,
      headers: teacherHeaders,
      payload: { questionScores: { [saQId]: 25 } },
    });
    expect(badGradeScore.statusCode).toBe(400);

    // Assigned teacher grades short answer -> 28/30 = 93%, GRADED & passed
    const gradedRes = await app.inject({
      method: "POST",
      url: `/api/v1/assessments/${assignmentId}/attempts/${saAttemptId}/grade`,
      headers: teacherHeaders,
      payload: {
        questionScores: { [saQId]: 18 },
        feedback: "Clear and accurate explanation of avoiding concentration dilution.",
      },
    });
    expect(gradedRes.statusCode).toBe(200);
    expect(gradedRes.json().data.status).toBe("GRADED");
    expect(gradedRes.json().data.earnedPoints).toBe(28);
    expect(gradedRes.json().data.totalPoints).toBe(30);
    expect(gradedRes.json().data.scorePercent).toBe(93);
    expect(gradedRes.json().data.passed).toBe(true);
    expect(gradedRes.json().data.feedback).toContain("Clear and accurate");
  });

  it("gates certificates on 100% lessons + passed assessments, verifies publicly, and auto-revokes on refund & Paystack chargeback", async () => {
    const owner = await registerUser("owner-p6b@edu.ng", "Cert Owner");
    const studentPaystack = await registerUser("stud-ps@edu.ng", "Paystack Scholar");
    const studentOffline = await registerUser("stud-off@edu.ng", "Offline Scholar");

    const tenant = await createTenant(owner.data.accessToken, "Abuja Premier Academy", "abuja-premier");
    const ownerHeaders = { authorization: `Bearer ${owner.data.accessToken}`, "x-tenant-id": tenant.id };
    const psHeaders = { authorization: `Bearer ${studentPaystack.data.accessToken}`, "x-tenant-id": tenant.id };
    const offHeaders = { authorization: `Bearer ${studentOffline.data.accessToken}`, "x-tenant-id": tenant.id };

    await inviteAndAccept(owner.data.accessToken, tenant.id, "stud-ps@edu.ng", studentPaystack.data.accessToken, ["STUDENT"]);
    await inviteAndAccept(owner.data.accessToken, tenant.id, "stud-off@edu.ng", studentOffline.data.accessToken, ["STUDENT"]);

    const { courseId, lesson1Id, lesson2Id, packageId } = await setupCourseAndPackage(
      owner.data.accessToken,
      tenant.id,
    );

    // Publish one required quiz
    const quizRes = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseId}/assessments`,
      headers: ownerHeaders,
      payload: {
        title: "Final Certification Exam",
        kind: "EXAM",
        passScorePercent: 80,
        maxAttempts: 3,
        isPublished: true,
        questions: [
          {
            questionType: "TRUE_FALSE",
            prompt: "Acids turn blue litmus paper red.",
            correctAnswer: "true",
            points: 10,
          },
        ],
      },
    });
    const quizId = quizRes.json().data.id as string;
    const qId = quizRes.json().data.questions[0].id as string;

    // --- Path A: Paystack checkout -> webhook settlement -> certificate -> chargeback auto-revocation ---
    const checkout = await app.inject({
      method: "POST",
      url: "/api/v1/payments/checkout/paystack",
      headers: psHeaders,
      payload: { packageId },
    });
    expect(checkout.statusCode).toBe(201);
    const paystackRef = checkout.json().data.reference as string;

    const successWh = signPaystack({
      event: "charge.success",
      data: {
        id: 7001,
        reference: paystackRef,
        amount: 1_000_000,
        currency: "NGN",
      },
    });
    const whRes = await app.inject({
      method: "POST",
      url: "/api/v1/webhooks/paystack",
      headers: {
        "content-type": "application/json",
        "x-paystack-signature": successWh.signature,
      },
      payload: successWh.payload,
    });
    expect(whRes.statusCode).toBe(200);

    // Complete only Lesson 1 -> claiming certificate blocked (400)
    await app.inject({
      method: "PUT",
      url: `/api/v1/learning/courses/${courseId}/lessons/${lesson1Id}/progress`,
      headers: psHeaders,
      payload: { completed: true, watchedSeconds: 600 },
    });
    const claimIncompleteLessons = await app.inject({
      method: "POST",
      url: `/api/v1/learning/courses/${courseId}/certificate`,
      headers: psHeaders,
      payload: {},
    });
    expect(claimIncompleteLessons.statusCode).toBe(400);

    // Complete Lesson 2 -> still blocked because exam not passed (400)
    await app.inject({
      method: "PUT",
      url: `/api/v1/learning/courses/${courseId}/lessons/${lesson2Id}/progress`,
      headers: psHeaders,
      payload: { completed: true, watchedSeconds: 900 },
    });
    const claimBeforeExam = await app.inject({
      method: "POST",
      url: `/api/v1/learning/courses/${courseId}/certificate`,
      headers: psHeaders,
      payload: {},
    });
    expect(claimBeforeExam.statusCode).toBe(400);

    // Pass exam
    const psStart = await app.inject({
      method: "POST",
      url: `/api/v1/assessments/${quizId}/attempts`,
      headers: psHeaders,
      payload: {},
    });
    await app.inject({
      method: "POST",
      url: `/api/v1/assessments/${quizId}/attempts/${psStart.json().data.attempt.id}/submit`,
      headers: psHeaders,
      payload: { answers: { [qId]: "true" } },
    });

    // Claim certificate -> 201 ISSUED
    const certRes = await app.inject({
      method: "POST",
      url: `/api/v1/learning/courses/${courseId}/certificate`,
      headers: psHeaders,
      payload: {},
    });
    expect(certRes.statusCode).toBe(201);
    const psCode = certRes.json().data.certificateCode as string;
    expect(psCode).toMatch(/^CERT-/);
    expect(certRes.json().data.status).toBe("ISSUED");

    // Public verification without auth returns valid: true
    const verifyOk = await app.inject({
      method: "GET",
      url: `/api/v1/certificates/verify/${psCode}`,
    });
    expect(verifyOk.statusCode).toBe(200);
    expect(verifyOk.json().data.valid).toBe(true);
    expect(verifyOk.json().data.status).toBe("ISSUED");
    expect(verifyOk.json().data.recipientName).toBe("Paystack Scholar");
    expect(verifyOk.json().data.institutionName).toBe("Abuja Premier Academy");

    // Trigger Paystack chargeback dispute webhook -> revokes entitlement AND certificate
    const disputeWh = signPaystack({
      event: "charge.dispute.create",
      data: {
        id: 7002,
        transaction: { reference: paystackRef },
      },
    });
    const disputeRes = await app.inject({
      method: "POST",
      url: "/api/v1/webhooks/paystack",
      headers: {
        "content-type": "application/json",
        "x-paystack-signature": disputeWh.signature,
      },
      payload: disputeWh.payload,
    });
    expect(disputeRes.statusCode).toBe(200);
    expect(disputeRes.json().data.revokedCertificateCount).toBe(1);

    // Public verification immediately shows REVOKED
    const verifyAfterDispute = await app.inject({
      method: "GET",
      url: `/api/v1/certificates/verify/${psCode}`,
    });
    expect(verifyAfterDispute.statusCode).toBe(200);
    expect(verifyAfterDispute.json().data.valid).toBe(false);
    expect(verifyAfterDispute.json().data.status).toBe("REVOKED");
    expect(verifyAfterDispute.json().data.revokedReason).toBe("PAYMENT_CHARGEBACK");

    // Learner received CERTIFICATE_REVOKED notification
    const psNotifs = await app.inject({
      method: "GET",
      url: "/api/v1/notifications",
      headers: psHeaders,
    });
    expect(
      psNotifs.json().data.items.some((n: { type: string }) => n.type === "CERTIFICATE_REVOKED"),
    ).toBe(true);

    // --- Path B: Offline payment -> certificate -> Finance manual refund auto-revocation ---
    const offlinePaymentId = await enrolStudentViaOffline(
      owner.data.accessToken,
      studentOffline.data.accessToken,
      tenant.id,
      packageId,
      "OFF-P6-REFUND-01",
    );

    await app.inject({
      method: "PUT",
      url: `/api/v1/learning/courses/${courseId}/lessons/${lesson1Id}/progress`,
      headers: offHeaders,
      payload: { completed: true, watchedSeconds: 300 },
    });
    await app.inject({
      method: "PUT",
      url: `/api/v1/learning/courses/${courseId}/lessons/${lesson2Id}/progress`,
      headers: offHeaders,
      payload: { completed: true, watchedSeconds: 300 },
    });
    const offStart = await app.inject({
      method: "POST",
      url: `/api/v1/assessments/${quizId}/attempts`,
      headers: offHeaders,
      payload: {},
    });
    await app.inject({
      method: "POST",
      url: `/api/v1/assessments/${quizId}/attempts/${offStart.json().data.attempt.id}/submit`,
      headers: offHeaders,
      payload: { answers: { [qId]: "true" } },
    });

    const offCertRes = await app.inject({
      method: "POST",
      url: `/api/v1/learning/courses/${courseId}/certificate`,
      headers: offHeaders,
      payload: {},
    });
    expect(offCertRes.statusCode).toBe(201);
    const offCode = offCertRes.json().data.certificateCode as string;

    // Staff registry lists both certificates
    const allCerts = await app.inject({
      method: "GET",
      url: "/api/v1/certificates",
      headers: ownerHeaders,
    });
    expect(allCerts.statusCode).toBe(200);
    expect(allCerts.json().data).toHaveLength(2);

    // Owner refunds the offline payment -> revokes certificate
    const refundRes = await app.inject({
      method: "POST",
      url: `/api/v1/payments/${offlinePaymentId}/refund`,
      headers: ownerHeaders,
      payload: { reason: "Duplicate transfer refund" },
    });
    expect(refundRes.statusCode).toBe(200);
    expect(refundRes.json().data.revokedCertificateCount).toBe(1);

    const verifyAfterRefund = await app.inject({
      method: "GET",
      url: `/api/v1/certificates/verify/${offCode}`,
    });
    expect(verifyAfterRefund.statusCode).toBe(200);
    expect(verifyAfterRefund.json().data.valid).toBe(false);
    expect(verifyAfterRefund.json().data.status).toBe("REVOKED");
    expect(verifyAfterRefund.json().data.revokedReason).toContain("PAYMENT_REFUNDED");
  });

  it("computes tenant analytics, manages notification read states, and preserves learner assessments/certificates during SOFT_FROZEN", async () => {
    const owner = await registerUser("owner-p6c@edu.ng", "Analytics Owner");
    const student = await registerUser("student-p6c@edu.ng", "Active Learner");
    const pendingStudent = await registerUser("pending-p6c@edu.ng", "Pending Learner");

    const tenant = await createTenant(owner.data.accessToken, "Enugu Tech Hub", "enugu-tech");
    const ownerHeaders = { authorization: `Bearer ${owner.data.accessToken}`, "x-tenant-id": tenant.id };
    const studentHeaders = { authorization: `Bearer ${student.data.accessToken}`, "x-tenant-id": tenant.id };
    const pendingHeaders = { authorization: `Bearer ${pendingStudent.data.accessToken}`, "x-tenant-id": tenant.id };

    await inviteAndAccept(owner.data.accessToken, tenant.id, "student-p6c@edu.ng", student.data.accessToken, ["STUDENT"]);
    await inviteAndAccept(owner.data.accessToken, tenant.id, "pending-p6c@edu.ng", pendingStudent.data.accessToken, ["STUDENT"]);

    const { courseId, lesson1Id, lesson2Id, packageId } = await setupCourseAndPackage(
      owner.data.accessToken,
      tenant.id,
    );

    // Publish quiz
    const quizRes = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseId}/assessments`,
      headers: ownerHeaders,
      payload: {
        title: "Core Mastery Check",
        kind: "QUIZ",
        passScorePercent: 70,
        maxAttempts: 3,
        isPublished: true,
        questions: [
          {
            questionType: "TRUE_FALSE",
            prompt: "Sodium has chemical symbol Na.",
            correctAnswer: "true",
            points: 10,
          },
        ],
      },
    });
    const quizId = quizRes.json().data.id as string;
    const qId = quizRes.json().data.questions[0].id as string;

    // Paystack payment settled for student (5% platform fee = 50,000 kobo, net = 950,000 kobo)
    const checkout = await app.inject({
      method: "POST",
      url: "/api/v1/payments/checkout/paystack",
      headers: studentHeaders,
      payload: { packageId },
    });
    const ref = checkout.json().data.reference as string;
    const wh = signPaystack({
      event: "charge.success",
      data: { id: 8801, reference: ref, amount: 1_000_000, currency: "NGN" },
    });
    await app.inject({
      method: "POST",
      url: "/api/v1/webhooks/paystack",
      headers: { "content-type": "application/json", "x-paystack-signature": wh.signature },
      payload: wh.payload,
    });

    // Pending offline payment from second student
    await app.inject({
      method: "POST",
      url: "/api/v1/payments/offline",
      headers: pendingHeaders,
      payload: {
        packageId,
        method: "OFFLINE_BANK_TRANSFER",
        externalReference: "PENDING-REF-01",
      },
    });

    // Put tenant into SOFT_FROZEN to test continuity (ADR-001)
    await stores.tenants.updateTenant(tenant.id, { status: "SOFT_FROZEN" });

    // Owner authoring new assessment is blocked during SOFT_FROZEN
    const frozenAuthoring = await app.inject({
      method: "POST",
      url: `/api/v1/courses/${courseId}/assessments`,
      headers: ownerHeaders,
      payload: { title: "Frozen Quiz Attempt", kind: "QUIZ" },
    });
    expect(frozenAuthoring.statusCode).toBe(403);
    expect(frozenAuthoring.json().error.code).toBe("TENANT_SOFT_FROZEN");

    // Existing paid learner can STILL complete lessons, pass quiz, and claim certificate while SOFT_FROZEN
    await app.inject({
      method: "PUT",
      url: `/api/v1/learning/courses/${courseId}/lessons/${lesson1Id}/progress`,
      headers: studentHeaders,
      payload: { completed: true, watchedSeconds: 600 },
    });
    await app.inject({
      method: "PUT",
      url: `/api/v1/learning/courses/${courseId}/lessons/${lesson2Id}/progress`,
      headers: studentHeaders,
      payload: { completed: true, watchedSeconds: 1200 },
    });
    const startRes = await app.inject({
      method: "POST",
      url: `/api/v1/assessments/${quizId}/attempts`,
      headers: studentHeaders,
      payload: {},
    });
    expect(startRes.statusCode).toBe(201);
    const submitRes = await app.inject({
      method: "POST",
      url: `/api/v1/assessments/${quizId}/attempts/${startRes.json().data.attempt.id}/submit`,
      headers: studentHeaders,
      payload: { answers: { [qId]: "true" } },
    });
    expect(submitRes.statusCode).toBe(200);
    expect(submitRes.json().data.passed).toBe(true);

    const claimFrozen = await app.inject({
      method: "POST",
      url: `/api/v1/learning/courses/${courseId}/certificate`,
      headers: studentHeaders,
      payload: {},
    });
    expect(claimFrozen.statusCode).toBe(201);

    // Student blocked from tenant analytics (403)
    const studentAnalytics = await app.inject({
      method: "GET",
      url: "/api/v1/analytics/overview",
      headers: studentHeaders,
    });
    expect(studentAnalytics.statusCode).toBe(403);

    // Owner views accurate tenant analytics overview
    const ownerAnalytics = await app.inject({
      method: "GET",
      url: "/api/v1/analytics/overview",
      headers: ownerHeaders,
    });
    expect(ownerAnalytics.statusCode).toBe(200);
    const ov = ownerAnalytics.json().data;
    expect(ov.revenue.grossRevenueKobo).toBe(1_000_000);
    expect(ov.revenue.platformFeesKobo).toBe(50_000);
    expect(ov.revenue.institutionNetKobo).toBe(950_000);
    expect(ov.revenue.succeededPaymentCount).toBe(1);
    expect(ov.revenue.pendingOfflineCount).toBe(1);
    expect(ov.engagement.activeLearners).toBe(1);
    expect(ov.engagement.lessonsCompleted).toBe(2);
    expect(ov.engagement.totalWatchMinutes).toBe(30);
    expect(ov.engagement.certificatesIssued).toBe(1);
    expect(ov.assessments.totalAssessments).toBe(1);
    expect(ov.assessments.gradedAttempts).toBe(1);
    expect(ov.assessments.passRatePercent).toBe(100);
    expect(ov.courses).toHaveLength(1);
    expect(ov.courses[0].avgCompletionPercent).toBe(100);
    expect(ov.courses[0].certificatesIssued).toBe(1);

    // In-app notifications read & mark-all-read workflow
    const notifFeed1 = await app.inject({
      method: "GET",
      url: "/api/v1/notifications",
      headers: studentHeaders,
    });
    expect(notifFeed1.statusCode).toBe(200);
    const initialUnread = notifFeed1.json().data.unreadCount as number;
    expect(initialUnread).toBeGreaterThanOrEqual(3); // payment confirmed + assessment graded + cert issued
    const firstNotifId = notifFeed1.json().data.items[0].id as string;

    const markOne = await app.inject({
      method: "POST",
      url: `/api/v1/notifications/${firstNotifId}/read`,
      headers: studentHeaders,
      payload: {},
    });
    expect(markOne.statusCode).toBe(200);
    expect(markOne.json().data.readAt).not.toBeNull();

    const notifFeed2 = await app.inject({
      method: "GET",
      url: "/api/v1/notifications",
      headers: studentHeaders,
    });
    expect(notifFeed2.json().data.unreadCount).toBe(initialUnread - 1);

    const markAll = await app.inject({
      method: "POST",
      url: "/api/v1/notifications/read-all",
      headers: studentHeaders,
      payload: {},
    });
    expect(markAll.statusCode).toBe(200);
    expect(markAll.json().data.markedCount).toBe(initialUnread - 1);

    const notifFeed3 = await app.inject({
      method: "GET",
      url: "/api/v1/notifications",
      headers: studentHeaders,
    });
    expect(notifFeed3.json().data.unreadCount).toBe(0);
  });
});
