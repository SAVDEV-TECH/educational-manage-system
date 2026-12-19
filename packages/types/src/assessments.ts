import { z } from "zod";

export const ASSESSMENT_KINDS = ["QUIZ", "EXAM", "ASSIGNMENT"] as const;
export type AssessmentKind = (typeof ASSESSMENT_KINDS)[number];

export const QUESTION_TYPES = ["MCQ", "TRUE_FALSE", "SHORT_ANSWER"] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export const ATTEMPT_STATUSES = [
  "IN_PROGRESS",
  "SUBMITTED_PENDING_GRADE",
  "GRADED",
] as const;
export type AttemptStatus = (typeof ATTEMPT_STATUSES)[number];

export const CERTIFICATE_STATUSES = ["ISSUED", "REVOKED"] as const;
export type CertificateStatus = (typeof CERTIFICATE_STATUSES)[number];

export const NOTIFICATION_TYPES = [
  "PAYMENT_APPROVED",
  "PAYMENT_REJECTED",
  "PAYMENT_REFUNDED",
  "ASSESSMENT_GRADED",
  "ASSESSMENT_PENDING_GRADE",
  "CERTIFICATE_ISSUED",
  "CERTIFICATE_REVOKED",
  "SYSTEM",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const createQuestionSchema = z
  .object({
    questionType: z.enum(QUESTION_TYPES),
    prompt: z.string().min(3).max(2000).transform((v) => v.trim()),
    options: z.array(z.string().min(1).max(300)).max(8).default([]),
    correctAnswer: z.string().max(1000).nullable().optional(),
    points: z.number().int().min(1).max(100).default(10),
  })
  .superRefine((val, ctx) => {
    if (val.questionType === "MCQ") {
      if (val.options.length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["options"],
          message: "MCQ questions require at least 2 options",
        });
      }
      if (!val.correctAnswer || !val.options.includes(val.correctAnswer)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["correctAnswer"],
          message: "MCQ correctAnswer must match one of the options",
        });
      }
    } else if (val.questionType === "TRUE_FALSE") {
      if (val.correctAnswer !== "true" && val.correctAnswer !== "false") {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["correctAnswer"],
          message: "TRUE_FALSE correctAnswer must be 'true' or 'false'",
        });
      }
    }
  });

export type CreateQuestionInput = z.infer<typeof createQuestionSchema>;

export const createAssessmentSchema = z.object({
  title: z.string().min(3).max(160).transform((v) => v.trim()),
  description: z.string().max(2000).nullable().optional(),
  lessonId: z.string().uuid().nullable().optional(),
  kind: z.enum(ASSESSMENT_KINDS).default("QUIZ"),
  passScorePercent: z.number().int().min(1).max(100).default(70),
  timeLimitMinutes: z.number().int().min(1).max(300).nullable().optional(),
  maxAttempts: z.number().int().min(1).max(20).default(3),
  isPublished: z.boolean().default(false),
  questions: z.array(createQuestionSchema).max(100).optional(),
});

export type CreateAssessmentInput = z.infer<typeof createAssessmentSchema>;

export const updateAssessmentSchema = z.object({
  title: z.string().min(3).max(160).transform((v) => v.trim()).optional(),
  description: z.string().max(2000).nullable().optional(),
  kind: z.enum(ASSESSMENT_KINDS).optional(),
  passScorePercent: z.number().int().min(1).max(100).optional(),
  timeLimitMinutes: z.number().int().min(1).max(300).nullable().optional(),
  maxAttempts: z.number().int().min(1).max(20).optional(),
  isPublished: z.boolean().optional(),
});

export type UpdateAssessmentInput = z.infer<typeof updateAssessmentSchema>;

export const submitAttemptSchema = z.object({
  answers: z.record(z.string().uuid(), z.string().max(5000)),
});

export type SubmitAttemptInput = z.infer<typeof submitAttemptSchema>;

export const gradeAttemptSchema = z.object({
  questionScores: z.record(z.string().uuid(), z.number().int().min(0).max(100)),
  feedback: z.string().max(2000).transform((v) => v.trim()).nullable().optional(),
});

export type GradeAttemptInput = z.infer<typeof gradeAttemptSchema>;

export interface AssessmentQuestionView {
  id: string;
  assessmentId: string;
  questionType: QuestionType;
  prompt: string;
  options: string[];
  correctAnswer?: string | null;
  points: number;
  position: number;
}

export interface AssessmentView {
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
  questionCount: number;
  totalPoints: number;
  questions: AssessmentQuestionView[];
  createdAt: string;
  updatedAt: string;
}

export interface AssessmentAttemptView {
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
  startedAt: string;
  expiresAt: string | null;
  submittedAt: string | null;
  gradedAt: string | null;
}

export interface CertificateView {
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
  issuedAt: string;
  revokedAt: string | null;
  revokedReason: string | null;
}

export interface PublicCertificateVerificationView {
  valid: boolean;
  certificateCode: string;
  status: CertificateStatus;
  recipientName: string;
  courseTitle: string;
  institutionName: string;
  issuedAt: string;
  revokedAt: string | null;
  revokedReason: string | null;
}

export interface NotificationView {
  id: string;
  tenantId: string;
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  metadata: Record<string, unknown>;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationFeedView {
  unreadCount: number;
  items: NotificationView[];
}

export interface CourseAnalyticsRowView {
  courseId: string;
  title: string;
  slug: string;
  status: string;
  enrolledCount: number;
  avgCompletionPercent: number;
  assessmentCount: number;
  certificatesIssued: number;
}

export interface TenantAnalyticsOverviewView {
  revenue: {
    grossRevenueKobo: number;
    platformFeesKobo: number;
    institutionNetKobo: number;
    succeededPaymentCount: number;
    pendingOfflineCount: number;
    refundedCount: number;
    chargebackCount: number;
  };
  engagement: {
    activeLearners: number;
    activeEntitlements: number;
    totalEnrolments: number;
    lessonsCompleted: number;
    totalWatchMinutes: number;
    certificatesIssued: number;
    certificatesRevoked: number;
  };
  assessments: {
    totalAssessments: number;
    totalAttempts: number;
    gradedAttempts: number;
    pendingGradingCount: number;
    passRatePercent: number;
  };
  courses: CourseAnalyticsRowView[];
}
