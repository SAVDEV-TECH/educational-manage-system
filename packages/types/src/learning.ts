import { z } from "zod";
import type { AssessmentKind, AttemptStatus, CertificateStatus } from "./assessments.js";
import type { CourseLevel, LessonContentType, VideoProvider } from "./courses.js";
import type {
  EnrolmentStatus,
  EntitlementStatus,
  PaymentMethod,
  PaymentStatus,
} from "./commercial.js";

export const LESSON_PROGRESS_STATUSES = ["NOT_STARTED", "IN_PROGRESS", "COMPLETED"] as const;
export type LessonProgressStatus = (typeof LESSON_PROGRESS_STATUSES)[number];

export const updateLessonProgressSchema = z.object({
  status: z.enum(LESSON_PROGRESS_STATUSES).optional(),
  watchedSeconds: z.number().int().min(0).max(86_400).optional(),
  lastPositionSeconds: z.number().int().min(0).max(86_400).optional(),
  completionPercent: z.number().int().min(0).max(100).optional(),
  completed: z.boolean().optional(),
});

export type UpdateLessonProgressInput = z.infer<typeof updateLessonProgressSchema>;

export interface LessonProgressView {
  lessonId: string;
  courseId: string;
  status: LessonProgressStatus;
  watchedSeconds: number;
  lastPositionSeconds: number;
  completionPercent: number;
  completedAt: string | null;
  lastAccessedAt: string;
}

export interface CourseProgressSummaryView {
  courseId: string;
  completedLessons: number;
  totalLessons: number;
  completionPercent: number;
  totalWatchedSeconds: number;
  lastLessonId: string | null;
  lastAccessedAt: string | null;
}

export interface LearnerAttachmentView {
  id: string;
  title: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  downloadUrl: string;
  expiresAt: string;
}

export interface LearnerLessonView {
  id: string;
  moduleId: string;
  title: string;
  contentType: LessonContentType;
  summary: string | null;
  durationMinutes: number | null;
  isFreePreview: boolean;
  position: number;
  locked: boolean;
  bodyMarkdown: string | null;
  videoProvider: VideoProvider | null;
  hasVideo: boolean;
  attachmentCount: number;
  progress: LessonProgressView | null;
}

export interface LearnerModuleView {
  id: string;
  title: string;
  description: string | null;
  position: number;
  lessons: LearnerLessonView[];
}

export interface LearnerCourseDetailView {
  course: {
    id: string;
    title: string;
    slug: string;
    description: string | null;
    category: string | null;
    level: CourseLevel;
    thumbnailUrl: string | null;
    estimatedDurationMinutes: number | null;
  };
  hasActiveAccess: boolean;
  accessSource: "ENROLMENT" | "STAFF" | "PREVIEW_ONLY";
  enrolmentStatus: EnrolmentStatus | null;
  enrolmentExpiresAt: string | null;
  progress: CourseProgressSummaryView;
  modules: LearnerModuleView[];
}

export interface SignedPlaybackView {
  lessonId: string;
  courseId: string;
  title: string;
  contentType: LessonContentType;
  isFreePreview: boolean;
  bodyMarkdown: string | null;
  videoProvider: VideoProvider | null;
  playbackUrl: string | null;
  signedToken: string | null;
  expiresAt: string;
  watermarkedFor: string;
  attachments: LearnerAttachmentView[];
}

export interface EnrolledCourseCardView {
  courseId: string;
  courseTitle: string;
  courseSlug: string;
  category: string | null;
  level: CourseLevel;
  thumbnailUrl: string | null;
  enrolmentStatus: EnrolmentStatus;
  expiresAt: string;
  completedLessons: number;
  totalLessons: number;
  completionPercent: number;
  nextLessonId: string | null;
  nextLessonTitle: string | null;
  lastAccessedAt: string | null;
}

export interface PublishedCourseSummaryView {
  id: string;
  title: string;
  slug: string;
  description: string | null;
  category: string | null;
  level: CourseLevel;
  thumbnailUrl: string | null;
  moduleCount: number;
  lessonCount: number;
  hasFreePreview: boolean;
  isEnrolled: boolean;
}

export interface LearnerDashboardView {
  summary: {
    activeEnrolments: number;
    completedCourses: number;
    totalLessonsCompleted: number;
    totalWatchMinutes: number;
  };
  enrolledCourses: EnrolledCourseCardView[];
  publishedCatalog: PublishedCourseSummaryView[];
}

export interface GuardianChildEntitlementView {
  id: string;
  packageName: string;
  status: EntitlementStatus;
  startsAt: string;
  expiresAt: string;
}

export interface GuardianRecentActivityView {
  courseId: string;
  courseTitle: string;
  lessonId: string;
  lessonTitle: string;
  status: LessonProgressStatus;
  completionPercent: number;
  watchedMinutes: number;
  completedAt: string | null;
  lastAccessedAt: string;
}

export type GuardianPerformanceBand =
  | "EXCELLENT"
  | "GOOD"
  | "NEEDS_ATTENTION"
  | "NO_DATA";

export interface GuardianPerformanceSummaryView {
  averageScorePercent: number | null;
  highestScorePercent: number | null;
  lowestScorePercent: number | null;
  totalAttempts: number;
  gradedAttempts: number;
  passedAttempts: number;
  pendingGradingCount: number;
  passRatePercent: number | null;
  certificatesEarned: number;
  performanceBand: GuardianPerformanceBand;
}

export interface GuardianAssessmentPerformanceView {
  attemptId: string;
  assessmentId: string;
  assessmentTitle: string;
  kind: AssessmentKind;
  courseId: string;
  courseTitle: string;
  attemptNumber: number;
  status: AttemptStatus;
  earnedPoints: number;
  totalPoints: number;
  scorePercent: number;
  passScorePercent: number;
  passed: boolean;
  feedback: string | null;
  startedAt: string;
  submittedAt: string | null;
  gradedAt: string | null;
}

export interface GuardianCertificateView {
  id: string;
  courseId: string;
  courseTitle: string;
  certificateCode: string;
  status: CertificateStatus;
  issuedAt: string;
  revokedAt: string | null;
  revokedReason: string | null;
}

export interface GuardianPaymentSummaryView {
  id: string;
  packageName: string;
  method: PaymentMethod;
  status: PaymentStatus;
  amountKobo: number;
  currency: "NGN";
  reference: string;
  createdAt: string;
  approvedAt: string | null;
  refundedAt: string | null;
}

export interface GuardianActivityTimelineItemView {
  id: string;
  category: "LESSON" | "ASSESSMENT" | "CERTIFICATE" | "PAYMENT";
  title: string;
  subtitle: string;
  badge: string;
  tone: "success" | "brand" | "warning" | "danger" | "neutral";
  occurredAt: string;
}

export interface GuardianChildOverviewView {
  child: {
    userId: string;
    email: string;
    fullName: string;
    relationship: "PARENT" | "GUARDIAN";
  };
  summary: {
    activeEntitlements: number;
    activeCourses: number;
    completedCourses: number;
    totalLessonsCompleted: number;
    totalWatchMinutes: number;
    averageScorePercent: number | null;
    passRatePercent: number | null;
    certificatesEarned: number;
    lastActiveAt: string | null;
  };
  performance: GuardianPerformanceSummaryView;
  entitlements: GuardianChildEntitlementView[];
  courses: EnrolledCourseCardView[];
  assessments: GuardianAssessmentPerformanceView[];
  certificates: GuardianCertificateView[];
  payments: GuardianPaymentSummaryView[];
  recentActivity: GuardianRecentActivityView[];
  activityTimeline: GuardianActivityTimelineItemView[];
}
