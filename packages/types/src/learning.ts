import { z } from "zod";
import type { CourseLevel, LessonContentType, VideoProvider } from "./courses.js";
import type { EnrolmentStatus, EntitlementStatus } from "./commercial.js";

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
  lastAccessedAt: string;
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
  };
  entitlements: GuardianChildEntitlementView[];
  courses: EnrolledCourseCardView[];
  recentActivity: GuardianRecentActivityView[];
}
