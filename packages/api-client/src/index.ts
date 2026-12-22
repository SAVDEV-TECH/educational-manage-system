import type {
  AcceptInvitationInput,
  AdminCreateGuardianLinkInput,
  ApiErrorBody,
  ApiResponse,
  ApproveOfflinePaymentInput,
  AssessmentAttemptView,
  AssessmentQuestionView,
  AssessmentView,
  AssignCourseStaffInput,
  AuditLogQueryInput,
  AuditLogView,
  AuthenticatedUserView,
  AuthProvidersView,
  AuthTokenResponse,
  CertificateView,
  ChangePasswordInput,
  CourseAssignmentDetailView,
  CourseCurriculumView,
  CourseEnrolmentView,
  CourseLessonView,
  CourseListQueryInput,
  CourseModuleView,
  CourseProgressSummaryView,
  CourseView,
  CreateAssessmentInput,
  CreateAttachmentInput,
  CreateCourseInput,
  CreateLessonInput,
  CreateMediaUploadIntentInput,
  CreateModuleInput,
  CreatePackageInput,
  CreateQuestionInput,
  CreateReceiptUploadIntentInput,
  CreateTenantInput,
  EntitlementListQueryInput,
  EntitlementSweepResultView,
  EntitlementView,
  ForgotPasswordInput,
  GoogleAuthInput,
  GradeAttemptInput,
  GuardianChildOverviewView,
  GuardianLinkView,
  InitiatePaystackCheckoutInput,
  InvitationView,
  InviteUserInput,
  LearnerCourseDetailView,
  LearnerDashboardView,
  LearningPackageView,
  LessonAttachmentView,
  LessonProgressView,
  LinkedChildView,
  LoginInput,
  MediaUploadIntentView,
  NotificationFeedView,
  NotificationView,
  PaginationMeta,
  PaymentListQueryInput,
  PaymentView,
  PaystackCheckoutView,
  PlatformOverviewView,
  PlatformTenantListQueryInput,
  PlatformTenantSummaryView,
  PlatformUpdateTenantStatusInput,
  PublicCertificateVerificationView,
  ReceiptUploadIntentView,
  RefundPaymentInput,
  RegisterInput,
  RejectOfflinePaymentInput,
  ReorderLessonsInput,
  ReorderModulesInput,
  ResetPasswordInput,
  SignedPlaybackView,
  SubmitAttemptInput,
  SubmitOfflinePaymentInput,
  TenantAnalyticsOverviewView,
  TenantMemberView,
  TenantOverviewView,
  TenantView,
  TenantWithRolesView,
  UpdateAssessmentInput,
  UpdateCourseInput,
  UpdateCourseStatusInput,
  UpdateLessonInput,
  UpdateLessonProgressInput,
  UpdateMemberRolesInput,
  UpdateMemberStatusInput,
  UpdateModuleInput,
  UpdatePackageInput,
  UpdateTenantInput,
  VerifyMfaInput,
} from "@edu/types";

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, body: ApiErrorBody) {
    super(body.message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = body.code;
    this.details = body.details;
  }
}

export interface ApiClientConfig {
  baseUrl: string;
  getAccessToken?: () => string | null;
  getTenantSlug?: () => string | null;
  credentials?: RequestCredentials;
}

export interface PaginatedResult<T> {
  items: T[];
  meta: PaginationMeta;
}

function buildQueryString(params: Record<string, string | number | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") {
      sp.set(k, String(v));
    }
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

export class EduApiClient {
  private readonly config: ApiClientConfig;

  constructor(config: ApiClientConfig) {
    this.config = config;
  }

  private async requestRaw<T>(
    path: string,
    init: RequestInit = {},
    tenantSlugOverride?: string,
    allowRefreshRetry = true,
  ): Promise<{ data: T; meta?: PaginationMeta | Record<string, unknown> }> {
    const headers = new Headers(init.headers);
    if (init.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    const token = this.config.getAccessToken?.();
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }

    const tenantSlug = tenantSlugOverride ?? this.config.getTenantSlug?.();
    if (tenantSlug) {
      headers.set("X-Tenant-Slug", tenantSlug);
    }

    const base = this.config.baseUrl.replace(/\/$/, "");
    const response = await fetch(`${base}${path}`, {
      ...init,
      headers,
      credentials: this.config.credentials ?? "include",
    });

    if (
      response.status === 401 &&
      allowRefreshRetry &&
      !path.startsWith("/auth/") &&
      !this.config.getAccessToken?.()
    ) {
      const refreshRes = await fetch(`${base}/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
        credentials: this.config.credentials ?? "include",
      }).catch(() => null);
      if (refreshRes?.ok) {
        return this.requestRaw<T>(path, init, tenantSlugOverride, false);
      }
    }

    const payload = (await response.json()) as ApiResponse<T>;
    if (!response.ok || !payload.success) {
      const errBody: ApiErrorBody = !payload.success
        ? payload.error
        : { code: "INTERNAL_ERROR", message: `HTTP ${response.status}` };
      throw new ApiClientError(response.status, errBody);
    }

    return { data: payload.data, meta: payload.meta };
  }

  private async request<T>(
    path: string,
    init: RequestInit = {},
    tenantSlugOverride?: string,
  ): Promise<T> {
    const { data } = await this.requestRaw<T>(path, init, tenantSlugOverride);
    return data;
  }

  private async requestPaginated<T>(
    path: string,
    tenantSlugOverride?: string,
  ): Promise<PaginatedResult<T>> {
    const { data, meta } = await this.requestRaw<T[]>(path, {}, tenantSlugOverride);
    const pageMeta = meta as PaginationMeta | undefined;
    return {
      items: data,
      meta: pageMeta ?? {
        page: 1,
        pageSize: data.length || 25,
        totalItems: data.length,
        totalPages: 1,
      },
    };
  }

  // Auth
  register(input: RegisterInput): Promise<AuthTokenResponse> {
    return this.request("/auth/register", { method: "POST", body: JSON.stringify(input) });
  }

  login(input: LoginInput): Promise<AuthTokenResponse> {
    return this.request("/auth/login", { method: "POST", body: JSON.stringify(input) });
  }

  getAuthProviders(): Promise<AuthProvidersView> {
    return this.request("/auth/providers");
  }

  loginWithGoogle(input: GoogleAuthInput): Promise<AuthTokenResponse & { isNewUser: boolean }> {
    return this.request("/auth/google", { method: "POST", body: JSON.stringify(input) });
  }

  logout(): Promise<{ loggedOut: boolean }> {
    return this.request("/auth/logout", { method: "POST" });
  }

  me(): Promise<{ user: AuthenticatedUserView }> {
    return this.request("/auth/me");
  }

  setupMfa(): Promise<{ secret: string; otpauthUri: string }> {
    return this.request("/auth/mfa/setup", { method: "POST", body: "{}" });
  }

  verifyMfa(input: VerifyMfaInput): Promise<{ mfaEnabled: boolean; accessToken: string }> {
    return this.request("/auth/mfa/verify", { method: "POST", body: JSON.stringify(input) });
  }

  forgotPassword(input: ForgotPasswordInput): Promise<{ requested: boolean; message: string }> {
    return this.request("/auth/forgot-password", { method: "POST", body: JSON.stringify(input) });
  }

  resetPassword(input: ResetPasswordInput): Promise<{ reset: boolean }> {
    return this.request("/auth/reset-password", { method: "POST", body: JSON.stringify(input) });
  }

  changePassword(input: ChangePasswordInput): Promise<{ changed: boolean }> {
    return this.request("/auth/change-password", { method: "POST", body: JSON.stringify(input) });
  }

  // Tenants
  createTenant(input: CreateTenantInput): Promise<TenantView> {
    return this.request("/tenants", { method: "POST", body: JSON.stringify(input) });
  }

  listMyTenants(): Promise<TenantWithRolesView[]> {
    return this.request("/tenants/mine");
  }

  getCurrentTenant(tenantSlug?: string): Promise<TenantView> {
    return this.request("/tenants/current", {}, tenantSlug);
  }

  getCurrentTenantOverview(tenantSlug?: string): Promise<TenantOverviewView> {
    return this.request("/tenants/current/overview", {}, tenantSlug);
  }

  updateCurrentTenant(input: UpdateTenantInput, tenantSlug?: string): Promise<TenantView> {
    return this.request(
      "/tenants/current",
      { method: "PATCH", body: JSON.stringify(input) },
      tenantSlug,
    );
  }

  // Users, Invitations & Guardian Links
  listUsers(tenantSlug?: string): Promise<TenantMemberView[]> {
    return this.request("/users", {}, tenantSlug);
  }

  listInvitations(tenantSlug?: string): Promise<InvitationView[]> {
    return this.request("/users/invitations", {}, tenantSlug);
  }

  inviteUser(
    input: InviteUserInput,
    tenantSlug?: string,
  ): Promise<{ invitationId: string; token: string; expiresAt: string }> {
    return this.request(
      "/users/invitations",
      { method: "POST", body: JSON.stringify(input) },
      tenantSlug,
    );
  }

  revokeInvitation(invitationId: string, tenantSlug?: string): Promise<InvitationView> {
    return this.request(`/users/invitations/${invitationId}`, { method: "DELETE" }, tenantSlug);
  }

  acceptInvitation(
    input: AcceptInvitationInput,
  ): Promise<{ tenantId: string; membershipId: string; roles: string[] }> {
    return this.request("/users/invitations/accept", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  updateMemberRoles(
    userId: string,
    input: UpdateMemberRolesInput,
    tenantSlug?: string,
  ): Promise<{ updated: boolean; roles: string[] }> {
    return this.request(
      `/users/${userId}/roles`,
      { method: "PATCH", body: JSON.stringify(input) },
      tenantSlug,
    );
  }

  updateMemberStatus(
    userId: string,
    input: UpdateMemberStatusInput,
    tenantSlug?: string,
  ): Promise<{ userId: string; status: string }> {
    return this.request(
      `/users/${userId}/status`,
      { method: "PATCH", body: JSON.stringify(input) },
      tenantSlug,
    );
  }

  listGuardianLinks(tenantSlug?: string): Promise<GuardianLinkView[]> {
    return this.request("/users/guardian-links", {}, tenantSlug);
  }

  createGuardianLink(
    input: AdminCreateGuardianLinkInput,
    tenantSlug?: string,
  ): Promise<{ id: string; guardianUserId: string; childUserId: string; relationship: string }> {
    return this.request(
      "/users/guardian-links",
      { method: "POST", body: JSON.stringify(input) },
      tenantSlug,
    );
  }

  revokeGuardianLink(linkId: string, tenantSlug?: string): Promise<{ id: string; status: string }> {
    return this.request(`/users/guardian-links/${linkId}`, { method: "DELETE" }, tenantSlug);
  }

  listMyChildren(tenantSlug?: string): Promise<LinkedChildView[]> {
    return this.request("/users/me/children", {}, tenantSlug);
  }

  // Courses & Curriculum (Phase 3)
  listCourses(tenantSlug?: string, query: Partial<CourseListQueryInput> = {}): Promise<CourseView[]> {
    const qs = buildQueryString({
      status: query.status,
      category: query.category,
      search: query.search,
    });
    return this.request(`/courses${qs}`, {}, tenantSlug);
  }

  getCourse(courseId: string, tenantSlug?: string): Promise<CourseView> {
    return this.request(`/courses/${courseId}`, {}, tenantSlug);
  }

  createCourse(input: CreateCourseInput, tenantSlug?: string): Promise<CourseView> {
    return this.request("/courses", { method: "POST", body: JSON.stringify(input) }, tenantSlug);
  }

  updateCourse(
    courseId: string,
    input: UpdateCourseInput,
    tenantSlug?: string,
  ): Promise<CourseView> {
    return this.request(
      `/courses/${courseId}`,
      { method: "PATCH", body: JSON.stringify(input) },
      tenantSlug,
    );
  }

  updateCourseStatus(
    courseId: string,
    input: UpdateCourseStatusInput,
    tenantSlug?: string,
  ): Promise<CourseView> {
    return this.request(
      `/courses/${courseId}/status`,
      { method: "POST", body: JSON.stringify(input) },
      tenantSlug,
    );
  }

  getCourseCurriculum(courseId: string, tenantSlug?: string): Promise<CourseCurriculumView> {
    return this.request(`/courses/${courseId}/curriculum`, {}, tenantSlug);
  }

  listCourseAssignments(
    courseId: string,
    tenantSlug?: string,
  ): Promise<CourseAssignmentDetailView[]> {
    return this.request(`/courses/${courseId}/assignments`, {}, tenantSlug);
  }

  assignCourseStaff(
    courseId: string,
    input: AssignCourseStaffInput,
    tenantSlug?: string,
  ): Promise<{ id: string; userId: string; assignmentRole: string }> {
    return this.request(
      `/courses/${courseId}/assignments`,
      { method: "POST", body: JSON.stringify(input) },
      tenantSlug,
    );
  }

  removeCourseStaff(
    courseId: string,
    userId: string,
    tenantSlug?: string,
  ): Promise<{ removed: boolean; userId: string }> {
    return this.request(`/courses/${courseId}/assignments/${userId}`, { method: "DELETE" }, tenantSlug);
  }

  createCourseModule(
    courseId: string,
    input: CreateModuleInput,
    tenantSlug?: string,
  ): Promise<CourseModuleView> {
    return this.request(
      `/courses/${courseId}/modules`,
      { method: "POST", body: JSON.stringify(input) },
      tenantSlug,
    );
  }

  updateCourseModule(
    courseId: string,
    moduleId: string,
    input: UpdateModuleInput,
    tenantSlug?: string,
  ): Promise<CourseModuleView> {
    return this.request(
      `/courses/${courseId}/modules/${moduleId}`,
      { method: "PATCH", body: JSON.stringify(input) },
      tenantSlug,
    );
  }

  deleteCourseModule(
    courseId: string,
    moduleId: string,
    tenantSlug?: string,
  ): Promise<{ deleted: boolean; moduleId: string }> {
    return this.request(
      `/courses/${courseId}/modules/${moduleId}`,
      { method: "DELETE" },
      tenantSlug,
    );
  }

  reorderCourseModules(
    courseId: string,
    input: ReorderModulesInput,
    tenantSlug?: string,
  ): Promise<CourseModuleView[]> {
    return this.request(
      `/courses/${courseId}/modules/reorder`,
      { method: "PUT", body: JSON.stringify(input) },
      tenantSlug,
    );
  }

  createCourseLesson(
    courseId: string,
    moduleId: string,
    input: CreateLessonInput,
    tenantSlug?: string,
  ): Promise<CourseLessonView> {
    return this.request(
      `/courses/${courseId}/modules/${moduleId}/lessons`,
      { method: "POST", body: JSON.stringify(input) },
      tenantSlug,
    );
  }

  updateCourseLesson(
    courseId: string,
    lessonId: string,
    input: UpdateLessonInput,
    tenantSlug?: string,
  ): Promise<CourseLessonView> {
    return this.request(
      `/courses/${courseId}/lessons/${lessonId}`,
      { method: "PATCH", body: JSON.stringify(input) },
      tenantSlug,
    );
  }

  deleteCourseLesson(
    courseId: string,
    lessonId: string,
    tenantSlug?: string,
  ): Promise<{ deleted: boolean; lessonId: string }> {
    return this.request(
      `/courses/${courseId}/lessons/${lessonId}`,
      { method: "DELETE" },
      tenantSlug,
    );
  }

  reorderCourseLessons(
    courseId: string,
    moduleId: string,
    input: ReorderLessonsInput,
    tenantSlug?: string,
  ): Promise<CourseLessonView[]> {
    return this.request(
      `/courses/${courseId}/modules/${moduleId}/lessons/reorder`,
      { method: "PUT", body: JSON.stringify(input) },
      tenantSlug,
    );
  }

  createMediaUploadIntent(
    courseId: string,
    input: CreateMediaUploadIntentInput,
    tenantSlug?: string,
  ): Promise<MediaUploadIntentView> {
    return this.request(
      `/courses/${courseId}/media/upload-intent`,
      { method: "POST", body: JSON.stringify(input) },
      tenantSlug,
    );
  }

  createLessonAttachment(
    courseId: string,
    lessonId: string,
    input: CreateAttachmentInput,
    tenantSlug?: string,
  ): Promise<LessonAttachmentView> {
    return this.request(
      `/courses/${courseId}/lessons/${lessonId}/attachments`,
      { method: "POST", body: JSON.stringify(input) },
      tenantSlug,
    );
  }

  deleteLessonAttachment(
    courseId: string,
    lessonId: string,
    attachmentId: string,
    tenantSlug?: string,
  ): Promise<{ deleted: boolean; attachmentId: string }> {
    return this.request(
      `/courses/${courseId}/lessons/${lessonId}/attachments/${attachmentId}`,
      { method: "DELETE" },
      tenantSlug,
    );
  }

  // Commercial Engine (Phase 4: Packages, Payments, Entitlements & Enrolments)
  listPackages(tenantSlug?: string): Promise<LearningPackageView[]> {
    return this.request("/packages", {}, tenantSlug);
  }

  getPackage(packageId: string, tenantSlug?: string): Promise<LearningPackageView> {
    return this.request(`/packages/${packageId}`, {}, tenantSlug);
  }

  createPackage(input: CreatePackageInput, tenantSlug?: string): Promise<LearningPackageView> {
    return this.request("/packages", { method: "POST", body: JSON.stringify(input) }, tenantSlug);
  }

  updatePackage(
    packageId: string,
    input: UpdatePackageInput,
    tenantSlug?: string,
  ): Promise<LearningPackageView> {
    return this.request(
      `/packages/${packageId}`,
      { method: "PATCH", body: JSON.stringify(input) },
      tenantSlug,
    );
  }

  listPayments(
    query: Partial<PaymentListQueryInput> = {},
    tenantSlug?: string,
  ): Promise<PaymentView[]> {
    const qs = buildQueryString({
      status: query.status,
      method: query.method,
      studentUserId: query.studentUserId,
    });
    return this.request(`/payments${qs}`, {}, tenantSlug);
  }

  listMyPayments(tenantSlug?: string): Promise<PaymentView[]> {
    return this.request("/payments/mine", {}, tenantSlug);
  }

  initiatePaystackCheckout(
    input: InitiatePaystackCheckoutInput,
    tenantSlug?: string,
  ): Promise<PaystackCheckoutView> {
    return this.request(
      "/payments/checkout/paystack",
      { method: "POST", body: JSON.stringify(input) },
      tenantSlug,
    );
  }

  verifyPaystackPayment(
    reference: string,
    tenantSlug?: string,
  ): Promise<{
    payment: PaymentView;
    verified: boolean;
    alreadySettled: boolean;
    gatewayStatus?: string;
    entitlement?: { id: string; status: string; expiresAt: string };
  }> {
    return this.request(
      "/payments/checkout/paystack/verify",
      { method: "POST", body: JSON.stringify({ reference }) },
      tenantSlug,
    );
  }

  createReceiptUploadIntent(
    input: CreateReceiptUploadIntentInput,
    tenantSlug?: string,
  ): Promise<ReceiptUploadIntentView> {
    return this.request(
      "/payments/offline/receipt-upload-intent",
      { method: "POST", body: JSON.stringify(input) },
      tenantSlug,
    );
  }

  submitOfflinePayment(
    input: SubmitOfflinePaymentInput,
    tenantSlug?: string,
  ): Promise<PaymentView> {
    return this.request(
      "/payments/offline",
      { method: "POST", body: JSON.stringify(input) },
      tenantSlug,
    );
  }

  approveOfflinePayment(
    paymentId: string,
    input: ApproveOfflinePaymentInput = {},
    tenantSlug?: string,
  ): Promise<{
    payment: PaymentView;
    awaitingCheckerApproval: boolean;
    entitlement: { id: string; status: string; expiresAt: string } | null;
  }> {
    return this.request(
      `/payments/${paymentId}/approve`,
      { method: "POST", body: JSON.stringify(input) },
      tenantSlug,
    );
  }

  rejectOfflinePayment(
    paymentId: string,
    input: RejectOfflinePaymentInput,
    tenantSlug?: string,
  ): Promise<PaymentView> {
    return this.request(
      `/payments/${paymentId}/reject`,
      { method: "POST", body: JSON.stringify(input) },
      tenantSlug,
    );
  }

  refundPayment(
    paymentId: string,
    input: RefundPaymentInput,
    tenantSlug?: string,
  ): Promise<{
    payment: PaymentView;
    entitlementRevoked: boolean;
    revokedEnrolmentCount: number;
    revokedCertificateCount: number;
  }> {
    return this.request(
      `/payments/${paymentId}/refund`,
      { method: "POST", body: JSON.stringify(input) },
      tenantSlug,
    );
  }

  listEntitlements(
    query: Partial<EntitlementListQueryInput> = {},
    tenantSlug?: string,
  ): Promise<EntitlementView[]> {
    const qs = buildQueryString({
      status: query.status,
      userId: query.userId,
    });
    return this.request(`/entitlements${qs}`, {}, tenantSlug);
  }

  listMyEntitlements(tenantSlug?: string): Promise<EntitlementView[]> {
    return this.request("/entitlements/mine", {}, tenantSlug);
  }

  listMyEnrolments(tenantSlug?: string): Promise<CourseEnrolmentView[]> {
    return this.request("/enrolments/mine", {}, tenantSlug);
  }

  sweepExpiredEntitlements(
    tenantSlug?: string,
    asOf?: string,
  ): Promise<EntitlementSweepResultView> {
    return this.request(
      "/entitlements/sweep-expired",
      { method: "POST", body: JSON.stringify(asOf ? { asOf } : {}) },
      tenantSlug,
    );
  }

  // Student Learning & Guardian Oversight (Phase 5)
  getLearningDashboard(tenantSlug?: string): Promise<LearnerDashboardView> {
    return this.request("/learning/dashboard", {}, tenantSlug);
  }

  getLearnerCourse(courseId: string, tenantSlug?: string): Promise<LearnerCourseDetailView> {
    return this.request(`/learning/courses/${courseId}`, {}, tenantSlug);
  }

  requestLessonPlayback(
    courseId: string,
    lessonId: string,
    tenantSlug?: string,
  ): Promise<SignedPlaybackView> {
    return this.request(
      `/learning/courses/${courseId}/lessons/${lessonId}/playback`,
      { method: "POST" },
      tenantSlug,
    );
  }

  updateLessonProgress(
    courseId: string,
    lessonId: string,
    input: UpdateLessonProgressInput,
    tenantSlug?: string,
  ): Promise<{ progress: LessonProgressView; courseSummary: CourseProgressSummaryView }> {
    return this.request(
      `/learning/courses/${courseId}/lessons/${lessonId}/progress`,
      { method: "PUT", body: JSON.stringify(input) },
      tenantSlug,
    );
  }

  getGuardianChildOverview(
    childUserId: string,
    tenantSlug?: string,
  ): Promise<GuardianChildOverviewView> {
    return this.request(`/learning/guardian/children/${childUserId}/overview`, {}, tenantSlug);
  }

  // Assessments, Grading, Certificates, Analytics & Notifications (Phase 6)
  listCourseAssessments(courseId: string, tenantSlug?: string): Promise<AssessmentView[]> {
    return this.request(`/courses/${courseId}/assessments`, {}, tenantSlug);
  }

  createCourseAssessment(
    courseId: string,
    input: CreateAssessmentInput,
    tenantSlug?: string,
  ): Promise<AssessmentView> {
    return this.request(
      `/courses/${courseId}/assessments`,
      { method: "POST", body: JSON.stringify(input) },
      tenantSlug,
    );
  }

  updateCourseAssessment(
    courseId: string,
    assessmentId: string,
    input: UpdateAssessmentInput,
    tenantSlug?: string,
  ): Promise<AssessmentView> {
    return this.request(
      `/courses/${courseId}/assessments/${assessmentId}`,
      { method: "PATCH", body: JSON.stringify(input) },
      tenantSlug,
    );
  }

  addAssessmentQuestion(
    courseId: string,
    assessmentId: string,
    input: CreateQuestionInput,
    tenantSlug?: string,
  ): Promise<AssessmentQuestionView> {
    return this.request(
      `/courses/${courseId}/assessments/${assessmentId}/questions`,
      { method: "POST", body: JSON.stringify(input) },
      tenantSlug,
    );
  }

  deleteAssessmentQuestion(
    courseId: string,
    assessmentId: string,
    questionId: string,
    tenantSlug?: string,
  ): Promise<{ deleted: boolean; questionId: string }> {
    return this.request(
      `/courses/${courseId}/assessments/${assessmentId}/questions/${questionId}`,
      { method: "DELETE" },
      tenantSlug,
    );
  }

  startAssessmentAttempt(
    assessmentId: string,
    tenantSlug?: string,
  ): Promise<{ attempt: AssessmentAttemptView; questions: AssessmentQuestionView[] }> {
    return this.request(`/assessments/${assessmentId}/attempts`, { method: "POST" }, tenantSlug);
  }

  submitAssessmentAttempt(
    assessmentId: string,
    attemptId: string,
    input: SubmitAttemptInput,
    tenantSlug?: string,
  ): Promise<AssessmentAttemptView> {
    return this.request(
      `/assessments/${assessmentId}/attempts/${attemptId}/submit`,
      { method: "POST", body: JSON.stringify(input) },
      tenantSlug,
    );
  }

  listAssessmentAttempts(
    assessmentId: string,
    tenantSlug?: string,
  ): Promise<AssessmentAttemptView[]> {
    return this.request(`/assessments/${assessmentId}/attempts`, {}, tenantSlug);
  }

  gradeAssessmentAttempt(
    assessmentId: string,
    attemptId: string,
    input: GradeAttemptInput,
    tenantSlug?: string,
  ): Promise<AssessmentAttemptView> {
    return this.request(
      `/assessments/${assessmentId}/attempts/${attemptId}/grade`,
      { method: "POST", body: JSON.stringify(input) },
      tenantSlug,
    );
  }

  claimCourseCertificate(courseId: string, tenantSlug?: string): Promise<CertificateView> {
    return this.request(
      `/learning/courses/${courseId}/certificate`,
      { method: "POST" },
      tenantSlug,
    );
  }

  listMyCertificates(tenantSlug?: string): Promise<CertificateView[]> {
    return this.request("/certificates/mine", {}, tenantSlug);
  }

  listTenantCertificates(tenantSlug?: string): Promise<CertificateView[]> {
    return this.request("/certificates", {}, tenantSlug);
  }

  verifyCertificate(code: string): Promise<PublicCertificateVerificationView> {
    return this.request(`/certificates/verify/${encodeURIComponent(code)}`);
  }

  getTenantAnalytics(tenantSlug?: string): Promise<TenantAnalyticsOverviewView> {
    return this.request("/analytics/overview", {}, tenantSlug);
  }

  listNotifications(tenantSlug?: string): Promise<NotificationFeedView> {
    return this.request("/notifications", {}, tenantSlug);
  }

  markNotificationRead(notificationId: string, tenantSlug?: string): Promise<NotificationView> {
    return this.request(`/notifications/${notificationId}/read`, { method: "POST" }, tenantSlug);
  }

  markAllNotificationsRead(tenantSlug?: string): Promise<{ markedCount: number }> {
    return this.request("/notifications/read-all", { method: "POST" }, tenantSlug);
  }

  // Audit Logs
  listAuditLogs(
    query: Partial<AuditLogQueryInput> = {},
    tenantSlug?: string,
  ): Promise<PaginatedResult<AuditLogView>> {
    const qs = buildQueryString({
      action: query.action,
      resourceType: query.resourceType,
      actorUserId: query.actorUserId,
      search: query.search,
      page: query.page,
      pageSize: query.pageSize,
    });
    return this.requestPaginated(`/audit-logs${qs}`, tenantSlug);
  }

  // Platform Super-Admin
  getPlatformOverview(): Promise<PlatformOverviewView> {
    return this.request("/platform/overview");
  }

  listPlatformTenants(
    query: Partial<PlatformTenantListQueryInput> = {},
  ): Promise<PaginatedResult<PlatformTenantSummaryView>> {
    const qs = buildQueryString({
      status: query.status,
      search: query.search,
      page: query.page,
      pageSize: query.pageSize,
    });
    return this.requestPaginated(`/platform/tenants${qs}`);
  }

  getPlatformTenant(tenantId: string): Promise<PlatformTenantSummaryView> {
    return this.request(`/platform/tenants/${tenantId}`);
  }

  updateTenantStatus(
    tenantId: string,
    input: PlatformUpdateTenantStatusInput,
  ): Promise<TenantView> {
    return this.request(`/tenants/${tenantId}/status`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  listPlatformAuditLogs(
    query: Partial<AuditLogQueryInput> = {},
  ): Promise<PaginatedResult<AuditLogView>> {
    const qs = buildQueryString({
      tenantId: query.tenantId,
      action: query.action,
      resourceType: query.resourceType,
      actorUserId: query.actorUserId,
      search: query.search,
      page: query.page,
      pageSize: query.pageSize,
    });
    return this.requestPaginated(`/platform/audit-logs${qs}`);
  }
}
