import { hashPassword } from "./core/crypto.js";
import type { PlatformStores } from "./repositories/contracts.js";

/**
 * Seeds realistic demo data into an in-memory PlatformStores instance so developers
 * can run and explore the full Phases 1–6 web experience locally without PostgreSQL.
 */
export async function seedInMemoryDemoData(stores: PlatformStores): Promise<void> {
  const passwordHash = hashPassword("Password123!");

  const superAdmin = await stores.users.createUser({
    email: "superadmin@platform.local",
    passwordHash,
    fullName: "Platform Super Admin",
    isMinor: false,
    platformRoles: ["SUPER_ADMIN"],
  });

  const acmeOwner = await stores.users.createUser({
    email: "owner@acme.local",
    passwordHash,
    fullName: "Adaeze Okafor",
    isMinor: false,
  });

  const acmeFinance = await stores.users.createUser({
    email: "finance@acme.local",
    passwordHash,
    fullName: "Chinedu Balogun",
    isMinor: false,
  });

  const acmeTeacher = await stores.users.createUser({
    email: "teacher@acme.local",
    passwordHash,
    fullName: "Tunde Adeyemi",
    isMinor: false,
  });

  const acmeStudent = await stores.users.createUser({
    email: "student@acme.local",
    passwordHash,
    fullName: "Zainab Musa",
    isMinor: false,
  });

  const acmeParent = await stores.users.createUser({
    email: "parent@acme.local",
    passwordHash,
    fullName: "Ibrahim Musa",
    isMinor: false,
  });

  const brightOwner = await stores.users.createUser({
    email: "owner@brightfuture.local",
    passwordHash,
    fullName: "Ngozi Eze",
    isMinor: false,
  });

  const acme = await stores.tenants.createTenantWithOwner({
    name: "Acme Tutorial Academy",
    slug: "acme-academy",
    timezone: "Africa/Lagos",
    ownerUserId: acmeOwner.id,
    planCode: "growth",
  });

  await stores.tenants.updateTenant(acme.id, {
    supportEmail: "support@acme.local",
    paystackSubaccountCode: "ACCT_acmeDemo01",
    primaryColor: "#0f172a",
    accentColor: "#4f46e5",
    tagline: "WAEC, JAMB & STEM Mastery — Lagos",
  });

  const bright = await stores.tenants.createTenantWithOwner({
    name: "BrightFuture Tutors",
    slug: "brightfuture-tutors",
    timezone: "Africa/Lagos",
    ownerUserId: brightOwner.id,
    planCode: "starter",
  });

  await stores.tenants.updateTenant(bright.id, {
    supportEmail: "support@brightfuture.local",
    tagline: "Personalised Exam Preparation — Abuja",
  });

  await stores.tenants.addMember(acme.id, acmeFinance.id, ["FINANCE_OFFICER"], acmeOwner.id);
  await stores.tenants.addMember(acme.id, acmeTeacher.id, ["TEACHER"], acmeOwner.id);
  await stores.tenants.addMember(acme.id, acmeStudent.id, ["STUDENT"], acmeOwner.id);
  await stores.tenants.addMember(acme.id, acmeParent.id, ["PARENT_GUARDIAN"], acmeOwner.id);

  await stores.tenants.createGuardianLink({
    tenantId: acme.id,
    guardianUserId: acmeParent.id,
    childUserId: acmeStudent.id,
    relationship: "PARENT",
  });

  // Course 1: Published WAEC Physics with 2 modules, 3 lessons, and 1 attachment
  const physics = await stores.courses.createCourse({
    tenantId: acme.id,
    title: "WAEC Physics Intensive",
    slug: "waec-physics",
    description:
      "Master mechanics, waves, electricity, and optics with worked past-question walkthroughs.",
    category: "WAEC",
    level: "INTERMEDIATE",
    estimatedDurationMinutes: 480,
    createdByUserId: acmeOwner.id,
  });

  await stores.courses.assignStaff({
    tenantId: acme.id,
    courseId: physics.id,
    userId: acmeTeacher.id,
    assignmentRole: "TEACHER",
    assignedByUserId: acmeOwner.id,
  });

  const mod1 = await stores.courses.createModule({
    tenantId: acme.id,
    courseId: physics.id,
    title: "Module 1: Kinematics & Motion",
    description: "Scalar vs vector quantities, velocity-time graphs, and SUVAT equations.",
    isPublished: true,
  });

  const lesson1 = await stores.courses.createLesson({
    tenantId: acme.id,
    courseId: physics.id,
    moduleId: mod1.id,
    title: "Introduction to Scalars & Vectors",
    contentType: "VIDEO",
    summary: "Free preview covering displacement, speed, velocity, and acceleration.",
    bodyMarkdown:
      "# Scalars vs Vectors\n\n- **Scalar:** magnitude only (mass, time, speed)\n- **Vector:** magnitude + direction (displacement, velocity, force)\n\nPractice resolving vectors into horizontal and vertical components before Lesson 2.",
    durationMinutes: 14,
    isFreePreview: true,
    videoProvider: "CLOUDFLARE_STREAM",
    streamVideoUid: "demo-stream-physics-01",
    videoPlaybackUrl: null,
  });

  const lesson2 = await stores.courses.createLesson({
    tenantId: acme.id,
    courseId: physics.id,
    moduleId: mod1.id,
    title: "Equations of Uniformly Accelerated Motion",
    contentType: "VIDEO",
    summary: "Deriving and applying v = u + at, s = ut + 1/2 at^2, and v^2 = u^2 + 2as.",
    bodyMarkdown:
      "# SUVAT Equations\n\n1. `v = u + at`\n2. `s = ut + 0.5 * a * t^2`\n3. `v^2 = u^2 + 2as`\n\nDownload the attached past-question sheet and attempt Questions 1–10.",
    durationMinutes: 22,
    isFreePreview: false,
    videoProvider: "CLOUDFLARE_STREAM",
    streamVideoUid: "demo-stream-physics-02",
    videoPlaybackUrl: null,
  });

  await stores.courses.createAttachment({
    tenantId: acme.id,
    courseId: physics.id,
    lessonId: lesson2.id,
    title: "WAEC Mechanics Worked Examples",
    fileName: "waec-mechanics-worksheet.pdf",
    mimeType: "application/pdf",
    sizeBytes: 420_000,
    storageProvider: "CLOUDFLARE_R2",
    storageKey: `tenants/${acme.id}/courses/${physics.id}/lessons/${lesson2.id}/waec-mechanics-worksheet.pdf`,
    publicUrl: null,
    uploadedByUserId: acmeTeacher.id,
  });

  const mod2 = await stores.courses.createModule({
    tenantId: acme.id,
    courseId: physics.id,
    title: "Module 2: Electricity & Circuits",
    description: "Ohm's law, series/parallel resistors, and electrical power.",
    isPublished: true,
  });

  await stores.courses.createLesson({
    tenantId: acme.id,
    courseId: physics.id,
    moduleId: mod2.id,
    title: "Ohm's Law & Circuit Analysis",
    contentType: "ARTICLE",
    summary: "Step-by-step circuit simplification for WAEC paper 2.",
    bodyMarkdown:
      "# Ohm's Law\n\n`V = I * R`\n\n- Series resistors: `R_total = R1 + R2`\n- Parallel resistors: `1/R_total = 1/R1 + 1/R2`",
    durationMinutes: 18,
    isFreePreview: false,
    videoProvider: null,
    streamVideoUid: null,
    videoPlaybackUrl: null,
  });

  await stores.courses.updateCourse(acme.id, physics.id, {
    status: "PUBLISHED",
    publishedAt: new Date(),
  });

  // Course 2: Published JAMB Mathematics (unlocked via bundle or preview)
  const maths = await stores.courses.createCourse({
    tenantId: acme.id,
    title: "JAMB Mathematics Mastery",
    slug: "jamb-maths",
    description: "Algebra, calculus, probability, and speed techniques for UTME CBT.",
    category: "JAMB",
    level: "ALL_LEVELS",
    estimatedDurationMinutes: 360,
    createdByUserId: acmeOwner.id,
  });

  const mathsMod = await stores.courses.createModule({
    tenantId: acme.id,
    courseId: maths.id,
    title: "Module 1: Quadratic & Polynomial Equations",
    description: "Factorization, completing the square, and discriminant shortcuts.",
    isPublished: true,
  });

  await stores.courses.createLesson({
    tenantId: acme.id,
    courseId: maths.id,
    moduleId: mathsMod.id,
    title: "UTME Algebra Speed Tricks (Free Preview)",
    contentType: "ARTICLE",
    summary: "Solve quadratic word problems in under 45 seconds.",
    bodyMarkdown: "# UTME Algebra Speed Tricks\n\nCheck sum and product of roots: `a + b = -B/A`, `ab = C/A`.",
    durationMinutes: 12,
    isFreePreview: true,
    videoProvider: null,
    streamVideoUid: null,
    videoPlaybackUrl: null,
  });

  await stores.courses.updateCourse(acme.id, maths.id, {
    status: "PUBLISHED",
    publishedAt: new Date(),
  });

  // Learning Packages (NGN kobo)
  const stemBundle = await stores.commercial.createPackage({
    tenantId: acme.id,
    name: "WAEC + JAMB STEM 30-Day Pass",
    slug: "waec-jamb-stem-30d",
    description: "Full 30-day access to WAEC Physics Intensive and JAMB Mathematics Mastery.",
    priceKobo: 1_500_000, // ₦15,000.00
    accessMode: "ROLLING_DAYS",
    durationDays: 30,
    cohortStartAt: null,
    cohortEndAt: null,
    courseIds: [physics.id, maths.id],
    isActive: true,
  });

  const physicsPass = await stores.commercial.createPackage({
    tenantId: acme.id,
    name: "WAEC Physics 60-Day Pass",
    slug: "waec-physics-60d",
    description: "Focused 60-day Physics preparation pass with downloadable worksheets.",
    priceKobo: 1_000_000, // ₦10,000.00
    accessMode: "ROLLING_DAYS",
    durationDays: 60,
    cohortStartAt: null,
    cohortEndAt: null,
    courseIds: [physics.id],
    isActive: true,
  });

  // Approved payment + active entitlement for acmeStudent on Physics pass
  const settledPayment = await stores.commercial.createPayment({
    tenantId: acme.id,
    packageId: physicsPass.id,
    studentUserId: acmeStudent.id,
    submittedByUserId: acmeParent.id,
    method: "PAYSTACK",
    amountKobo: physicsPass.priceKobo,
    platformFeeKobo: 50_000,
    institutionNetKobo: 950_000,
    reference: "edu_acme_demo_settled_001",
    externalReference: null,
    paystackSubaccountCode: "ACCT_acmeDemo01",
    receiptStorageKey: null,
    notes: "Paid via Paystack demo checkout",
    packageSnapshot: {
      packageId: physicsPass.id,
      name: physicsPass.name,
      priceKobo: physicsPass.priceKobo,
      accessMode: "ROLLING_DAYS",
      durationDays: 60,
      cohortStartAt: null,
      cohortEndAt: null,
      courseIds: [physics.id],
    },
  });

  await stores.commercial.updatePayment(acme.id, settledPayment.id, {
    status: "SUCCEEDED",
    approvedAt: new Date(),
  });

  await stores.commercial.grantOrExtendEntitlement({
    tenantId: acme.id,
    userId: acmeStudent.id,
    packageId: physicsPass.id,
    courseIds: [physics.id],
    accessMode: "ROLLING_DAYS",
    durationDays: 60,
    cohortStartAt: null,
    cohortEndAt: null,
    paymentId: settledPayment.id,
  });

  // Student completed Lesson 1 so progress bars & guardian portal look alive immediately
  await stores.learning.upsertLessonProgress({
    tenantId: acme.id,
    userId: acmeStudent.id,
    courseId: physics.id,
    lessonId: lesson1.id,
    completed: true,
    watchedSeconds: 840,
    lastPositionSeconds: 840,
  });

  // Phase 6: Seed a published WAEC Physics Quiz (MCQ + TRUE_FALSE + SHORT_ANSWER) and welcome notification
  await stores.assessments.createAssessment({
    tenantId: acme.id,
    courseId: physics.id,
    lessonId: lesson2.id,
    title: "Kinematics & Circuits Checkpoint",
    description:
      "Mixed auto-graded (MCQ / True-False) and teacher-graded (Short Answer) WAEC Physics quiz.",
    kind: "QUIZ",
    passScorePercent: 70,
    timeLimitMinutes: 30,
    maxAttempts: 3,
    isPublished: true,
    createdByUserId: acmeTeacher.id,
    questions: [
      {
        questionType: "MCQ",
        prompt: "Which of the following is a vector quantity?",
        options: ["Mass", "Speed", "Displacement", "Temperature"],
        correctAnswer: "Displacement",
        points: 10,
      },
      {
        questionType: "TRUE_FALSE",
        prompt: "According to Ohm's law at constant temperature, V = I × R.",
        options: ["true", "false"],
        correctAnswer: "true",
        points: 10,
      },
      {
        questionType: "SHORT_ANSWER",
        prompt: "Briefly explain the difference between velocity and speed using a practical example.",
        options: [],
        correctAnswer: null,
        points: 10,
      },
    ],
  });

  await stores.notifications.create({
    tenantId: acme.id,
    userId: acmeStudent.id,
    type: "PAYMENT_APPROVED",
    title: "Welcome to WAEC Physics Intensive!",
    body: "Your 60-day pass is active. Complete all 3 lessons and pass the Kinematics & Circuits Checkpoint to claim your verifiable certificate.",
    metadata: { courseId: physics.id },
  });

  // One pending offline bank transfer payment so Finance console has an actionable approval row
  await stores.commercial.createPayment({
    tenantId: acme.id,
    packageId: stemBundle.id,
    studentUserId: acmeStudent.id,
    submittedByUserId: acmeParent.id,
    method: "OFFLINE_BANK_TRANSFER",
    amountKobo: stemBundle.priceKobo,
    platformFeeKobo: 0,
    institutionNetKobo: stemBundle.priceKobo,
    reference: "off_acme_demo_pending_002",
    externalReference: "GTB-2026-88412",
    paystackSubaccountCode: null,
    receiptStorageKey: `tenants/${acme.id}/receipts/demo-gtb-transfer.pdf`,
    notes: "Parent bank transfer for full STEM bundle upgrade",
    packageSnapshot: {
      packageId: stemBundle.id,
      name: stemBundle.name,
      priceKobo: stemBundle.priceKobo,
      accessMode: "ROLLING_DAYS",
      durationDays: 30,
      cohortStartAt: null,
      cohortEndAt: null,
      courseIds: [physics.id, maths.id],
    },
  });

  await stores.audit.append({
    tenantId: acme.id,
    actorUserId: superAdmin.id,
    action: "system.demo_workspace_initialized",
    resourceType: "tenant",
    resourceId: acme.id,
    metadata: { slug: acme.slug, mode: "in-memory-demo" },
  });
}
