import type {
  AssessmentKind,
  AttemptStatus,
  CertificateStatus,
  CourseLevel,
  CourseStatus,
  EnrolmentStatus,
  EntitlementStatus,
  LessonContentType,
  LessonProgressStatus,
  MediaStorageProvider,
  NotificationType,
  PackageAccessMode,
  PackageCourseSummary,
  PaymentMethod,
  PaymentStatus,
  PlatformRole,
  QuestionType,
  TenantRole,
  TenantStatus,
  VideoProvider,
} from "@edu/types";

export interface UserRecord {
  id: string;
  email: string;
  passwordHash: string;
  fullName: string;
  phone: string | null;
  isMinor: boolean;
  dateOfBirth: string | null;
  mfaEnabled: boolean;
  mfaSecretEncrypted: string | null;
  status: "ACTIVE" | "SUSPENDED" | "DELETED";
  platformRoles: PlatformRole[];
  createdAt: Date;
}

export interface SessionRecord {
  id: string;
  userId: string;
  refreshTokenHash: string;
  familyId: string;
  userAgent: string | null;
  ipAddress: string | null;
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
}

export interface PasswordResetTokenRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
}

export interface TenantRecord {
  id: string;
  name: string;
  slug: string;
  status: TenantStatus;
  currency: "NGN";
  timezone: string;
  supportEmail: string | null;
  requireOfflineMakerChecker: boolean;
  gracePeriodDays: number;
  allowMinorSelfSignup: boolean;
  paystackSubaccountCode: string | null;
  logoUrl: string | null;
  primaryColor: string;
  accentColor: string;
  tagline: string | null;
  createdAt: Date;
}

export interface MembershipRecord {
  id: string;
  tenantId: string;
  userId: string;
  status: "ACTIVE" | "INVITED" | "SUSPENDED";
  roles: TenantRole[];
  joinedAt: Date;
}

export interface InvitationRecord {
  id: string;
  tenantId: string;
  email: string;
  fullName: string | null;
  tokenHash: string;
  roleCodes: TenantRole[];
  invitedByUserId: string;
  expiresAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
}

export interface CourseRecord {
  id: string;
  tenantId: string;
  title: string;
  slug: string;
  description: string | null;
  category: string | null;
  level: CourseLevel;
  thumbnailUrl: string | null;
  estimatedDurationMinutes: number | null;
  status: CourseStatus;
  publishedAt: Date | null;
  scheduledPublishAt: Date | null;
  createdByUserId: string;
  createdAt: Date;
  updatedAt: Date;
  moduleCount?: number;
  lessonCount?: number;
}

export interface CourseAssignmentRecord {
  id: string;
  tenantId: string;
  courseId: string;
  userId: string;
  assignmentRole: "TEACHER" | "TEACHING_ASSISTANT";
  assignedByUserId: string;
  createdAt: Date;
}

export interface CourseAssignmentDetailRecord extends CourseAssignmentRecord {
  email: string;
  fullName: string;
}

export interface CourseModuleRecord {
  id: string;
  tenantId: string;
  courseId: string;
  title: string;
  description: string | null;
  position: number;
  isPublished: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface CourseLessonRecord {
  id: string;
  tenantId: string;
  courseId: string;
  moduleId: string;
  title: string;
  contentType: LessonContentType;
  summary: string | null;
  bodyMarkdown: string | null;
  durationMinutes: number | null;
  isFreePreview: boolean;
  position: number;
  videoProvider: VideoProvider | null;
  streamVideoUid: string | null;
  videoPlaybackUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface LessonAttachmentRecord {
  id: string;
  tenantId: string;
  courseId: string;
  lessonId: string;
  title: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storageProvider: MediaStorageProvider;
  storageKey: string;
  publicUrl: string | null;
  uploadedByUserId: string;
  createdAt: Date;
}

export interface CourseListFilter {
  status?: CourseStatus;
  category?: string;
  search?: string;
}

export interface CoursePatch {
  title?: string;
  description?: string | null;
  category?: string | null;
  level?: CourseLevel;
  thumbnailUrl?: string | null;
  estimatedDurationMinutes?: number | null;
  status?: CourseStatus;
  publishedAt?: Date | null;
  scheduledPublishAt?: Date | null;
}

export interface ModulePatch {
  title?: string;
  description?: string | null;
  isPublished?: boolean;
}

export interface LessonPatch {
  moduleId?: string;
  title?: string;
  contentType?: LessonContentType;
  summary?: string | null;
  bodyMarkdown?: string | null;
  durationMinutes?: number | null;
  isFreePreview?: boolean;
  videoProvider?: VideoProvider | null;
  streamVideoUid?: string | null;
  videoPlaybackUrl?: string | null;
}

export interface GuardianLinkRecord {
  id: string;
  tenantId: string;
  guardianUserId: string;
  childUserId: string;
  relationship: "PARENT" | "GUARDIAN";
  status: string;
  createdAt: Date;
}

export interface ConsentRecordInput {
  tenantId?: string | null;
  subjectUserId: string;
  guardianUserId?: string | null;
  consentType: string;
  granted: boolean;
  evidenceRef?: string | null;
  ipAddress?: string | null;
}

export interface AuditLogRecord {
  id: string;
  tenantId: string | null;
  actorUserId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  metadata: Record<string, unknown>;
  ipAddress: string | null;
  createdAt: Date;
}

export interface UserRepository {
  findById(id: string): Promise<UserRecord | null>;
  findByEmail(email: string): Promise<UserRecord | null>;
  createUser(input: {
    email: string;
    passwordHash: string;
    fullName: string;
    phone?: string;
    isMinor: boolean;
    dateOfBirth?: string;
    platformRoles?: PlatformRole[];
  }): Promise<UserRecord>;
  updateMfa(userId: string, mfaEnabled: boolean, mfaSecretEncrypted: string | null): Promise<void>;
  updatePasswordHash(userId: string, passwordHash: string): Promise<void>;
  createSession(input: {
    userId: string;
    refreshTokenHash: string;
    familyId: string;
    userAgent: string | null;
    ipAddress: string | null;
    expiresAt: Date;
  }): Promise<SessionRecord>;
  findSessionByRefreshHash(hash: string): Promise<SessionRecord | null>;
  revokeSession(sessionId: string): Promise<void>;
  revokeSessionFamily(familyId: string): Promise<void>;
  revokeAllSessionsForUser(userId: string): Promise<void>;
  createPasswordResetToken(input: {
    userId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<PasswordResetTokenRecord>;
  consumePasswordResetToken(tokenHash: string, now?: Date): Promise<PasswordResetTokenRecord | null>;
}

export interface TenantPatch {
  name?: string;
  timezone?: string;
  supportEmail?: string | null;
  requireOfflineMakerChecker?: boolean;
  allowMinorSelfSignup?: boolean;
  paystackSubaccountCode?: string | null;
  gracePeriodDays?: number;
  logoUrl?: string | null;
  primaryColor?: string;
  accentColor?: string;
  tagline?: string | null;
  status?: TenantStatus;
}

export interface TenantMemberRecord {
  userId: string;
  email: string;
  fullName: string;
  roles: TenantRole[];
  status: "ACTIVE" | "INVITED" | "SUSPENDED";
  joinedAt: Date;
}

export interface GuardianLinkDetailRecord {
  id: string;
  guardianUserId: string;
  guardianEmail: string;
  guardianFullName: string;
  childUserId: string;
  childEmail: string;
  childFullName: string;
  relationship: "PARENT" | "GUARDIAN";
  status: string;
  createdAt: Date;
}

export interface AuditLogFilter {
  tenantId?: string | null;
  action?: string;
  resourceType?: string;
  actorUserId?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface PlatformTenantFilter {
  status?: TenantStatus;
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface PlatformTenantSummaryRecord {
  tenant: TenantRecord;
  planCode: string | null;
  subscriptionStatus: string | null;
  memberCount: number;
  courseCount: number;
  pendingInvitationCount: number;
}

export interface TenantStatsRecord {
  memberCount: number;
  activeMemberCount: number;
  suspendedMemberCount: number;
  pendingInvitationCount: number;
  courseCount: number;
  guardianLinkCount: number;
  recentAuditCount: number;
}

export interface PlatformStatsRecord {
  totalTenants: number;
  activeTenants: number;
  softFrozenTenants: number;
  suspendedTenants: number;
  totalUsers: number;
  totalCourses: number;
  recentAuditCount: number;
}

export interface TenantRepository {
  findById(tenantId: string): Promise<TenantRecord | null>;
  findBySlug(slug: string): Promise<TenantRecord | null>;
  listMembershipsForUser(userId: string): Promise<Array<{ tenant: TenantRecord; membership: MembershipRecord }>>;
  findMembership(tenantId: string, userId: string): Promise<MembershipRecord | null>;
  createTenantWithOwner(input: {
    name: string;
    slug: string;
    timezone: string;
    ownerUserId: string;
    planCode: string;
  }): Promise<TenantRecord>;
  updateTenant(tenantId: string, patch: TenantPatch): Promise<TenantRecord>;
  listTenantUsers(tenantId: string): Promise<TenantMemberRecord[]>;
  setMemberRoles(tenantId: string, userId: string, roles: TenantRole[], grantedBy: string): Promise<void>;
  setMemberStatus(tenantId: string, userId: string, status: "ACTIVE" | "SUSPENDED"): Promise<MembershipRecord>;
  addMember(tenantId: string, userId: string, roles: TenantRole[], grantedBy: string): Promise<MembershipRecord>;
  createInvitation(input: {
    tenantId: string;
    email: string;
    fullName: string | null;
    tokenHash: string;
    roleCodes: TenantRole[];
    invitedByUserId: string;
    expiresAt: Date;
  }): Promise<InvitationRecord>;
  listInvitationsForTenant(tenantId: string): Promise<InvitationRecord[]>;
  findInvitationByIdForTenant(tenantId: string, invitationId: string): Promise<InvitationRecord | null>;
  findInvitationByTokenHash(tokenHash: string): Promise<InvitationRecord | null>;
  markInvitationAccepted(invitationId: string): Promise<void>;
  markInvitationRevoked(tenantId: string, invitationId: string): Promise<InvitationRecord>;
  createGuardianLink(input: {
    tenantId: string;
    guardianUserId: string;
    childUserId: string;
    relationship: "PARENT" | "GUARDIAN";
  }): Promise<GuardianLinkRecord>;
  listGuardianLinksForTenant(tenantId: string): Promise<GuardianLinkDetailRecord[]>;
  revokeGuardianLink(tenantId: string, linkId: string): Promise<GuardianLinkRecord>;
  listLinkedChildren(
    tenantId: string,
    guardianUserId: string,
  ): Promise<Array<{ childUserId: string; email: string; fullName: string; relationship: "PARENT" | "GUARDIAN" }>>;
  getTenantStats(tenantId: string): Promise<TenantStatsRecord>;
  listAllTenants(filter: PlatformTenantFilter): Promise<{ items: PlatformTenantSummaryRecord[]; totalItems: number }>;
  getTenantSummary(tenantId: string): Promise<PlatformTenantSummaryRecord | null>;
  getPlatformStats(): Promise<PlatformStatsRecord>;
}

export interface CourseRepository {
  listAllForTenant(tenantId: string, filter?: CourseListFilter): Promise<CourseRecord[]>;
  listAssignedForUser(tenantId: string, userId: string, filter?: CourseListFilter): Promise<CourseRecord[]>;
  findByIdForTenant(tenantId: string, courseId: string): Promise<CourseRecord | null>;
  createCourse(input: {
    tenantId: string;
    title: string;
    slug: string;
    description: string | null;
    category?: string | null;
    level?: CourseLevel;
    thumbnailUrl?: string | null;
    estimatedDurationMinutes?: number | null;
    createdByUserId: string;
  }): Promise<CourseRecord>;
  updateCourse(tenantId: string, courseId: string, patch: CoursePatch): Promise<CourseRecord>;
  assignStaff(input: {
    tenantId: string;
    courseId: string;
    userId: string;
    assignmentRole: "TEACHER" | "TEACHING_ASSISTANT";
    assignedByUserId: string;
  }): Promise<CourseAssignmentRecord>;
  listAssignmentsForCourse(tenantId: string, courseId: string): Promise<CourseAssignmentDetailRecord[]>;
  removeStaffAssignment(tenantId: string, courseId: string, userId: string): Promise<void>;
  isUserAssignedToCourse(tenantId: string, courseId: string, userId: string): Promise<boolean>;

  listModulesForCourse(tenantId: string, courseId: string): Promise<CourseModuleRecord[]>;
  findModuleByIdForCourse(tenantId: string, courseId: string, moduleId: string): Promise<CourseModuleRecord | null>;
  createModule(input: {
    tenantId: string;
    courseId: string;
    title: string;
    description: string | null;
    isPublished: boolean;
  }): Promise<CourseModuleRecord>;
  updateModule(tenantId: string, courseId: string, moduleId: string, patch: ModulePatch): Promise<CourseModuleRecord>;
  deleteModule(tenantId: string, courseId: string, moduleId: string): Promise<void>;
  reorderModules(tenantId: string, courseId: string, moduleIds: string[]): Promise<CourseModuleRecord[]>;

  listLessonsForCourse(tenantId: string, courseId: string): Promise<CourseLessonRecord[]>;
  findLessonByIdForCourse(tenantId: string, courseId: string, lessonId: string): Promise<CourseLessonRecord | null>;
  createLesson(input: {
    tenantId: string;
    courseId: string;
    moduleId: string;
    title: string;
    contentType: LessonContentType;
    summary: string | null;
    bodyMarkdown: string | null;
    durationMinutes: number | null;
    isFreePreview: boolean;
    videoProvider: VideoProvider | null;
    streamVideoUid: string | null;
    videoPlaybackUrl: string | null;
  }): Promise<CourseLessonRecord>;
  updateLesson(tenantId: string, courseId: string, lessonId: string, patch: LessonPatch): Promise<CourseLessonRecord>;
  deleteLesson(tenantId: string, courseId: string, lessonId: string): Promise<void>;
  reorderLessons(tenantId: string, courseId: string, moduleId: string, lessonIds: string[]): Promise<CourseLessonRecord[]>;

  listAttachmentsForCourse(tenantId: string, courseId: string): Promise<LessonAttachmentRecord[]>;
  createAttachment(input: {
    tenantId: string;
    courseId: string;
    lessonId: string;
    title: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    storageProvider: MediaStorageProvider;
    storageKey: string;
    publicUrl: string | null;
    uploadedByUserId: string;
  }): Promise<LessonAttachmentRecord>;
  deleteAttachment(tenantId: string, courseId: string, lessonId: string, attachmentId: string): Promise<void>;
}

export interface ConsentRepository {
  record(input: ConsentRecordInput): Promise<void>;
}

export interface AuditRepository {
  append(input: {
    tenantId?: string | null;
    actorUserId?: string | null;
    action: string;
    resourceType: string;
    resourceId?: string | null;
    metadata?: Record<string, unknown>;
    ipAddress?: string | null;
  }): Promise<AuditLogRecord>;
  listForTenant(tenantId: string, limit?: number): Promise<AuditLogRecord[]>;
  listAll(limit?: number): Promise<AuditLogRecord[]>;
  query(filter: AuditLogFilter): Promise<{ items: AuditLogRecord[]; totalItems: number }>;
}

export interface LearningPackageRecord {
  id: string;
  tenantId: string;
  name: string;
  slug: string;
  description: string | null;
  priceKobo: number;
  currency: "NGN";
  accessMode: PackageAccessMode;
  durationDays: number | null;
  cohortStartAt: Date | null;
  cohortEndAt: Date | null;
  isActive: boolean;
  courseIds: string[];
  courses: PackageCourseSummary[];
  createdAt: Date;
  updatedAt: Date;
}

export interface PackagePatch {
  name?: string;
  description?: string | null;
  priceKobo?: number;
  accessMode?: PackageAccessMode;
  durationDays?: number | null;
  cohortStartAt?: Date | null;
  cohortEndAt?: Date | null;
  courseIds?: string[];
  isActive?: boolean;
}

export interface PackageSnapshot {
  packageId: string;
  name: string;
  priceKobo: number;
  accessMode: PackageAccessMode;
  durationDays: number | null;
  cohortStartAt: string | null;
  cohortEndAt: string | null;
  courseIds: string[];
}

export interface PaymentRecord {
  id: string;
  tenantId: string;
  packageId: string;
  packageName: string;
  studentUserId: string;
  studentEmail: string;
  studentFullName: string;
  submittedByUserId: string;
  method: PaymentMethod;
  status: PaymentStatus;
  amountKobo: number;
  platformFeeKobo: number;
  institutionNetKobo: number;
  currency: "NGN";
  reference: string;
  externalReference: string | null;
  paystackSubaccountCode: string | null;
  receiptStorageKey: string | null;
  notes: string | null;
  makerUserId: string | null;
  makerVerifiedAt: Date | null;
  approvedByUserId: string | null;
  approvedAt: Date | null;
  rejectedReason: string | null;
  refundedAt: Date | null;
  refundReason: string | null;
  packageSnapshot: PackageSnapshot;
  createdAt: Date;
  updatedAt: Date;
}

export interface PaymentPatch {
  status?: PaymentStatus;
  makerUserId?: string | null;
  makerVerifiedAt?: Date | null;
  approvedByUserId?: string | null;
  approvedAt?: Date | null;
  rejectedReason?: string | null;
  refundedAt?: Date | null;
  refundReason?: string | null;
  notes?: string | null;
}

export interface PaymentFilter {
  status?: PaymentStatus;
  method?: PaymentMethod;
  studentUserId?: string;
}

export interface EntitlementRecord {
  id: string;
  tenantId: string;
  userId: string;
  userEmail: string;
  userFullName: string;
  packageId: string;
  packageName: string;
  status: EntitlementStatus;
  startsAt: Date;
  expiresAt: Date;
  lastPaymentId: string | null;
  revokedAt: Date | null;
  revokedReason: string | null;
  courseIds: string[];
  createdAt: Date;
  updatedAt: Date;
}

export interface EntitlementFilter {
  status?: EntitlementStatus;
  userId?: string;
}

export interface CourseEnrolmentRecord {
  id: string;
  tenantId: string;
  userId: string;
  courseId: string;
  courseTitle: string;
  courseSlug: string;
  entitlementId: string;
  status: EnrolmentStatus;
  enrolledAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
}

export interface CommercialRepository {
  listPackagesForTenant(tenantId: string, options?: { activeOnly?: boolean }): Promise<LearningPackageRecord[]>;
  findPackageByIdForTenant(tenantId: string, packageId: string): Promise<LearningPackageRecord | null>;
  createPackage(input: {
    tenantId: string;
    name: string;
    slug: string;
    description: string | null;
    priceKobo: number;
    accessMode: PackageAccessMode;
    durationDays: number | null;
    cohortStartAt: Date | null;
    cohortEndAt: Date | null;
    courseIds: string[];
    isActive: boolean;
  }): Promise<LearningPackageRecord>;
  updatePackage(tenantId: string, packageId: string, patch: PackagePatch): Promise<LearningPackageRecord>;

  createPayment(input: {
    tenantId: string;
    packageId: string;
    studentUserId: string;
    submittedByUserId: string;
    method: PaymentMethod;
    amountKobo: number;
    platformFeeKobo: number;
    institutionNetKobo: number;
    reference: string;
    externalReference: string | null;
    paystackSubaccountCode: string | null;
    receiptStorageKey: string | null;
    notes: string | null;
    packageSnapshot: PackageSnapshot;
  }): Promise<PaymentRecord>;
  findPaymentByIdForTenant(tenantId: string, paymentId: string): Promise<PaymentRecord | null>;
  findPaymentByReference(reference: string): Promise<PaymentRecord | null>;
  listPaymentsForTenant(tenantId: string, filter?: PaymentFilter): Promise<PaymentRecord[]>;
  updatePayment(tenantId: string, paymentId: string, patch: PaymentPatch): Promise<PaymentRecord>;

  grantOrExtendEntitlement(input: {
    tenantId: string;
    userId: string;
    packageId: string;
    courseIds: string[];
    accessMode: PackageAccessMode;
    durationDays: number | null;
    cohortStartAt: Date | null;
    cohortEndAt: Date | null;
    paymentId: string;
    now?: Date;
  }): Promise<{ entitlement: EntitlementRecord; enrolments: CourseEnrolmentRecord[] }>;
  revokeEntitlementByPayment(
    tenantId: string,
    paymentId: string,
    reason: string,
    now?: Date,
  ): Promise<{
    entitlement: EntitlementRecord | null;
    revokedEnrolmentCount: number;
    revokedCertificateCount: number;
  }>;
  listEntitlementsForTenant(tenantId: string, filter?: EntitlementFilter): Promise<EntitlementRecord[]>;
  listEnrolmentsForUser(tenantId: string, userId: string): Promise<CourseEnrolmentRecord[]>;
  listEnrolmentsForTenant(tenantId: string): Promise<CourseEnrolmentRecord[]>;
  sweepExpiredEntitlements(options?: {
    tenantId?: string;
    now?: Date;
  }): Promise<{ expiredEntitlementCount: number; expiredEnrolmentCount: number }>;

  recordWebhookEventOnce(
    provider: string,
    eventKey: string,
    eventType: string,
    payloadJson: Record<string, unknown>,
  ): Promise<boolean>;
}

export interface LessonProgressRecord {
  id: string;
  tenantId: string;
  userId: string;
  courseId: string;
  lessonId: string;
  status: LessonProgressStatus;
  watchedSeconds: number;
  lastPositionSeconds: number;
  completionPercent: number;
  completedAt: Date | null;
  lastAccessedAt: Date;
  updatedAt: Date;
}

export interface LearningRepository {
  upsertLessonProgress(input: {
    tenantId: string;
    userId: string;
    courseId: string;
    lessonId: string;
    status?: LessonProgressStatus;
    watchedSeconds?: number;
    lastPositionSeconds?: number;
    completionPercent?: number;
    completed?: boolean;
    now?: Date;
  }): Promise<LessonProgressRecord>;
  listProgressForUserInCourse(
    tenantId: string,
    userId: string,
    courseId: string,
  ): Promise<LessonProgressRecord[]>;
  listProgressForUser(tenantId: string, userId: string): Promise<LessonProgressRecord[]>;
  listProgressForTenant(tenantId: string): Promise<LessonProgressRecord[]>;
}

export interface AssessmentQuestionRecord {
  id: string;
  tenantId: string;
  assessmentId: string;
  questionType: QuestionType;
  prompt: string;
  options: string[];
  correctAnswer: string | null;
  points: number;
  position: number;
  createdAt: Date;
}

export interface AssessmentRecord {
  id: string;
  tenantId: string;
  courseId: string;
  lessonId: string | null;
  title: string;
  description: string | null;
  kind: AssessmentKind;
  passScorePercent: number;
  timeLimitMinutes: number | null;
  maxAttempts: number;
  isPublished: boolean;
  createdByUserId: string;
  questions: AssessmentQuestionRecord[];
  createdAt: Date;
  updatedAt: Date;
}

export interface AssessmentPatch {
  title?: string;
  description?: string | null;
  kind?: AssessmentKind;
  passScorePercent?: number;
  timeLimitMinutes?: number | null;
  maxAttempts?: number;
  isPublished?: boolean;
}

export interface AssessmentAttemptRecord {
  id: string;
  tenantId: string;
  assessmentId: string;
  assessmentTitle: string;
  courseId: string;
  userId: string;
  userEmail: string;
  userFullName: string;
  attemptNumber: number;
  status: AttemptStatus;
  answers: Record<string, string>;
  questionScores: Record<string, number>;
  earnedPoints: number;
  totalPoints: number;
  scorePercent: number;
  passed: boolean;
  feedback: string | null;
  gradedByUserId: string | null;
  startedAt: Date;
  expiresAt: Date | null;
  submittedAt: Date | null;
  gradedAt: Date | null;
}

export interface CertificateRecord {
  id: string;
  tenantId: string;
  tenantName: string;
  userId: string;
  userEmail: string;
  userFullName: string;
  courseId: string;
  courseTitle: string;
  entitlementId: string | null;
  certificateCode: string;
  status: CertificateStatus;
  issuedAt: Date;
  revokedAt: Date | null;
  revokedReason: string | null;
}

export interface NotificationRecord {
  id: string;
  tenantId: string;
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  metadata: Record<string, unknown>;
  readAt: Date | null;
  createdAt: Date;
}

export interface AssessmentsRepository {
  listAssessmentsForCourse(tenantId: string, courseId: string): Promise<AssessmentRecord[]>;
  listAssessmentsForTenant(tenantId: string): Promise<AssessmentRecord[]>;
  findAssessmentByIdForTenant(tenantId: string, assessmentId: string): Promise<AssessmentRecord | null>;
  createAssessment(input: {
    tenantId: string;
    courseId: string;
    lessonId: string | null;
    title: string;
    description: string | null;
    kind: AssessmentKind;
    passScorePercent: number;
    timeLimitMinutes: number | null;
    maxAttempts: number;
    isPublished: boolean;
    createdByUserId: string;
    questions?: Array<{
      questionType: QuestionType;
      prompt: string;
      options: string[];
      correctAnswer: string | null;
      points: number;
    }>;
  }): Promise<AssessmentRecord>;
  updateAssessment(
    tenantId: string,
    assessmentId: string,
    patch: AssessmentPatch,
  ): Promise<AssessmentRecord>;
  addQuestion(input: {
    tenantId: string;
    assessmentId: string;
    questionType: QuestionType;
    prompt: string;
    options: string[];
    correctAnswer: string | null;
    points: number;
  }): Promise<AssessmentQuestionRecord>;
  deleteQuestion(tenantId: string, assessmentId: string, questionId: string): Promise<void>;

  createAttempt(input: {
    tenantId: string;
    assessmentId: string;
    courseId: string;
    userId: string;
    attemptNumber: number;
    totalPoints: number;
    expiresAt: Date | null;
  }): Promise<AssessmentAttemptRecord>;
  findAttemptByIdForTenant(
    tenantId: string,
    attemptId: string,
  ): Promise<AssessmentAttemptRecord | null>;
  listAttemptsForAssessment(
    tenantId: string,
    assessmentId: string,
    userId?: string,
  ): Promise<AssessmentAttemptRecord[]>;
  listAttemptsForTenant(tenantId: string): Promise<AssessmentAttemptRecord[]>;
  updateAttempt(
    tenantId: string,
    attemptId: string,
    patch: {
      status?: AttemptStatus;
      answers?: Record<string, string>;
      questionScores?: Record<string, number>;
      earnedPoints?: number;
      totalPoints?: number;
      scorePercent?: number;
      passed?: boolean;
      feedback?: string | null;
      gradedByUserId?: string | null;
      submittedAt?: Date | null;
      gradedAt?: Date | null;
    },
  ): Promise<AssessmentAttemptRecord>;

  issueCertificate(input: {
    tenantId: string;
    userId: string;
    courseId: string;
    entitlementId: string | null;
    certificateCode: string;
  }): Promise<CertificateRecord>;
  findCertificateByCode(code: string): Promise<CertificateRecord | null>;
  listCertificatesForTenant(tenantId: string, userId?: string): Promise<CertificateRecord[]>;
}

export interface NotificationsRepository {
  create(input: {
    tenantId: string;
    userId: string;
    type: NotificationType;
    title: string;
    body: string;
    metadata?: Record<string, unknown>;
  }): Promise<NotificationRecord>;
  listForUser(tenantId: string, userId: string, limit?: number): Promise<NotificationRecord[]>;
  markRead(tenantId: string, userId: string, notificationId: string): Promise<NotificationRecord>;
  markAllRead(tenantId: string, userId: string): Promise<number>;
}

export interface PlatformStores {
  users: UserRepository;
  tenants: TenantRepository;
  courses: CourseRepository;
  commercial: CommercialRepository;
  learning: LearningRepository;
  assessments: AssessmentsRepository;
  notifications: NotificationsRepository;
  consents: ConsentRepository;
  audit: AuditRepository;
  checkHealth?: () => Promise<boolean>;
}
