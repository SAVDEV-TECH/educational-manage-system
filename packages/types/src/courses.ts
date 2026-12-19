import { z } from "zod";

export const COURSE_STATUSES = [
  "DRAFT",
  "SCHEDULED",
  "PUBLISHED",
  "ARCHIVED",
  "WITHDRAWN",
] as const;

export type CourseStatus = (typeof COURSE_STATUSES)[number];

export const COURSE_LEVELS = [
  "ALL_LEVELS",
  "BEGINNER",
  "INTERMEDIATE",
  "ADVANCED",
] as const;

export type CourseLevel = (typeof COURSE_LEVELS)[number];

export const LESSON_CONTENT_TYPES = [
  "VIDEO",
  "ARTICLE",
  "RESOURCE",
  "QUIZ_PLACEHOLDER",
] as const;

export type LessonContentType = (typeof LESSON_CONTENT_TYPES)[number];

export const VIDEO_PROVIDERS = ["CLOUDFLARE_STREAM", "EXTERNAL"] as const;
export type VideoProvider = (typeof VIDEO_PROVIDERS)[number];

export const MEDIA_STORAGE_PROVIDERS = ["CLOUDFLARE_R2", "CLOUDFLARE_STREAM"] as const;
export type MediaStorageProvider = (typeof MEDIA_STORAGE_PROVIDERS)[number];

const safeHttpUrlSchema = z
  .string()
  .trim()
  .url("Enter a valid URL")
  .max(500)
  .refine(
    (value) => value.startsWith("https://") || value.startsWith("http://"),
    "Only http:// and https:// URLs are allowed",
  );

export const ALLOWED_ATTACHMENT_MIME_TYPES = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/plain",
  "text/markdown",
  "image/png",
  "image/jpeg",
  "image/webp",
  "audio/mpeg",
  "video/mp4",
  "application/zip",
] as const;

export const MAX_ATTACHMENT_SIZE_BYTES = 500 * 1024 * 1024; // 500 MB

export const createCourseSchema = z.object({
  title: z.string().min(3).max(160).transform((v) => v.trim()),
  slug: z
    .string()
    .min(3)
    .max(80)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  description: z.string().max(4000).optional(),
  category: z.string().min(2).max(64).transform((v) => v.trim()).optional(),
  level: z.enum(COURSE_LEVELS).default("ALL_LEVELS"),
  thumbnailUrl: safeHttpUrlSchema.nullable().optional(),
  estimatedDurationMinutes: z.number().int().min(1).max(60_000).nullable().optional(),
});

export type CreateCourseInput = z.infer<typeof createCourseSchema>;

export const updateCourseSchema = z.object({
  title: z.string().min(3).max(160).transform((v) => v.trim()).optional(),
  description: z.string().max(4000).nullable().optional(),
  category: z.string().min(2).max(64).transform((v) => v.trim()).nullable().optional(),
  level: z.enum(COURSE_LEVELS).optional(),
  thumbnailUrl: safeHttpUrlSchema.nullable().optional(),
  estimatedDurationMinutes: z.number().int().min(1).max(60_000).nullable().optional(),
});

export type UpdateCourseInput = z.infer<typeof updateCourseSchema>;

export const updateCourseStatusSchema = z.object({
  status: z.enum(COURSE_STATUSES),
  scheduledPublishAt: z.string().datetime().nullable().optional(),
  reason: z.string().max(500).transform((v) => v.trim()).optional(),
});

export type UpdateCourseStatusInput = z.infer<typeof updateCourseStatusSchema>;

export const courseListQuerySchema = z.object({
  status: z.enum(COURSE_STATUSES).optional(),
  category: z.string().trim().min(1).max(64).optional(),
  search: z.string().trim().min(1).max(120).optional(),
});

export type CourseListQueryInput = z.infer<typeof courseListQuerySchema>;

export const assignCourseStaffSchema = z.object({
  userId: z.string().uuid(),
  assignmentRole: z.enum(["TEACHER", "TEACHING_ASSISTANT"]),
});

export type AssignCourseStaffInput = z.infer<typeof assignCourseStaffSchema>;

export const createModuleSchema = z.object({
  title: z.string().min(2).max(160).transform((v) => v.trim()),
  description: z.string().max(2000).nullable().optional(),
  isPublished: z.boolean().default(true),
});

export type CreateModuleInput = z.infer<typeof createModuleSchema>;

export const updateModuleSchema = z.object({
  title: z.string().min(2).max(160).transform((v) => v.trim()).optional(),
  description: z.string().max(2000).nullable().optional(),
  isPublished: z.boolean().optional(),
});

export type UpdateModuleInput = z.infer<typeof updateModuleSchema>;

export const reorderModulesSchema = z.object({
  moduleIds: z.array(z.string().uuid()).min(1),
});

export type ReorderModulesInput = z.infer<typeof reorderModulesSchema>;

export const createLessonSchema = z.object({
  title: z.string().min(2).max(160).transform((v) => v.trim()),
  contentType: z.enum(LESSON_CONTENT_TYPES).default("VIDEO"),
  summary: z.string().max(1000).nullable().optional(),
  bodyMarkdown: z.string().max(50_000).nullable().optional(),
  durationMinutes: z.number().int().min(1).max(1440).nullable().optional(),
  isFreePreview: z.boolean().default(false),
  videoProvider: z.enum(VIDEO_PROVIDERS).nullable().optional(),
  streamVideoUid: z.string().trim().min(4).max(128).nullable().optional(),
  videoPlaybackUrl: safeHttpUrlSchema.nullable().optional(),
});

export type CreateLessonInput = z.infer<typeof createLessonSchema>;

export const updateLessonSchema = z.object({
  moduleId: z.string().uuid().optional(),
  title: z.string().min(2).max(160).transform((v) => v.trim()).optional(),
  contentType: z.enum(LESSON_CONTENT_TYPES).optional(),
  summary: z.string().max(1000).nullable().optional(),
  bodyMarkdown: z.string().max(50_000).nullable().optional(),
  durationMinutes: z.number().int().min(1).max(1440).nullable().optional(),
  isFreePreview: z.boolean().optional(),
  videoProvider: z.enum(VIDEO_PROVIDERS).nullable().optional(),
  streamVideoUid: z.string().trim().min(4).max(128).nullable().optional(),
  videoPlaybackUrl: safeHttpUrlSchema.nullable().optional(),
});

export type UpdateLessonInput = z.infer<typeof updateLessonSchema>;

export const reorderLessonsSchema = z.object({
  lessonIds: z.array(z.string().uuid()).min(1),
});

export type ReorderLessonsInput = z.infer<typeof reorderLessonsSchema>;

export const createAttachmentSchema = z.object({
  title: z.string().min(2).max(160).transform((v) => v.trim()),
  fileName: z
    .string()
    .min(1)
    .max(255)
    .transform((v) => v.trim())
    .refine(
      (v) => !v.includes("..") && !v.includes("/") && !v.includes("\\"),
      "File name must not contain path separators",
    ),
  mimeType: z.enum(ALLOWED_ATTACHMENT_MIME_TYPES),
  sizeBytes: z.number().int().min(1).max(MAX_ATTACHMENT_SIZE_BYTES),
  storageProvider: z.enum(MEDIA_STORAGE_PROVIDERS).default("CLOUDFLARE_R2"),
  storageKey: z.string().trim().min(8).max(500).optional(),
  publicUrl: safeHttpUrlSchema.nullable().optional(),
});

export type CreateAttachmentInput = z.infer<typeof createAttachmentSchema>;

export const createMediaUploadIntentSchema = z.object({
  kind: z.enum(["ATTACHMENT", "VIDEO"]),
  fileName: z
    .string()
    .min(1)
    .max(255)
    .transform((v) => v.trim())
    .refine(
      (v) => !v.includes("..") && !v.includes("/") && !v.includes("\\"),
      "File name must not contain path separators",
    ),
  mimeType: z.enum(ALLOWED_ATTACHMENT_MIME_TYPES),
  sizeBytes: z.number().int().min(1).max(MAX_ATTACHMENT_SIZE_BYTES),
});

export type CreateMediaUploadIntentInput = z.infer<typeof createMediaUploadIntentSchema>;

export interface CourseView {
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
  publishedAt: string | null;
  scheduledPublishAt: string | null;
  moduleCount: number;
  lessonCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CourseAssignmentDetailView {
  id: string;
  courseId: string;
  userId: string;
  email: string;
  fullName: string;
  assignmentRole: "TEACHER" | "TEACHING_ASSISTANT";
  assignedByUserId: string;
  createdAt: string;
}

export interface LessonAttachmentView {
  id: string;
  lessonId: string;
  title: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storageProvider: MediaStorageProvider;
  storageKey: string;
  publicUrl: string | null;
  uploadedByUserId: string;
  createdAt: string;
}

export interface CourseLessonView {
  id: string;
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
  attachments: LessonAttachmentView[];
  createdAt: string;
  updatedAt: string;
}

export interface CourseModuleView {
  id: string;
  courseId: string;
  title: string;
  description: string | null;
  position: number;
  isPublished: boolean;
  lessons: CourseLessonView[];
  createdAt: string;
  updatedAt: string;
}

export interface CourseCurriculumView {
  course: CourseView;
  modules: CourseModuleView[];
  assignments: CourseAssignmentDetailView[];
}

export interface MediaUploadIntentView {
  uploadId: string;
  provider: MediaStorageProvider;
  storageKey: string;
  uploadUrl: string;
  method: "PUT" | "POST";
  expiresAt: string;
  maxSizeBytes: number;
}
