"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ApiClientError } from "@edu/api-client";
import {
  ALLOWED_ATTACHMENT_MIME_TYPES,
  COURSE_LEVELS,
  LESSON_CONTENT_TYPES,
  type CourseCurriculumView,
  type CourseLevel,
  type CourseStatus,
  type LessonContentType,
  type MediaUploadIntentView,
  type TenantMemberView,
  type TenantView,
} from "@edu/types";
import { Alert, Badge, Button, Card, EmptyState, Input, Select, Textarea } from "@edu/ui";
import { createApiClient } from "@/lib/api";
import { TenantShell } from "@/components/TenantShell";

function statusTone(status: CourseStatus) {
  if (status === "PUBLISHED") return "success" as const;
  if (status === "SCHEDULED") return "brand" as const;
  if (status === "DRAFT") return "warning" as const;
  if (status === "WITHDRAWN") return "danger" as const;
  return "neutral" as const;
}

export default function CourseCurriculumStudioPage() {
  const params = useParams<{ slug: string; courseId: string }>();
  const slug = params.slug;
  const courseId = params.courseId;

  const [tenant, setTenant] = useState<TenantView | null>(null);
  const [curriculum, setCurriculum] = useState<CourseCurriculumView | null>(null);
  const [members, setMembers] = useState<TenantMemberView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [lastUploadIntent, setLastUploadIntent] = useState<MediaUploadIntentView | null>(null);

  // Course metadata form
  const [courseTitle, setCourseTitle] = useState("");
  const [courseDesc, setCourseDesc] = useState("");
  const [courseCategory, setCourseCategory] = useState("");
  const [courseLevel, setCourseLevel] = useState<CourseLevel>("ALL_LEVELS");
  const [courseDuration, setCourseDuration] = useState("");
  const [courseThumb, setCourseThumb] = useState("");

  // Add module form
  const [newModTitle, setNewModTitle] = useState("");
  const [newModDesc, setNewModDesc] = useState("");

  // Add lesson form (scoped to selected module)
  const [activeModId, setActiveModId] = useState<string | null>(null);
  const [lessonTitle, setLessonTitle] = useState("");
  const [lessonType, setLessonType] = useState<LessonContentType>("VIDEO");
  const [lessonDuration, setLessonDuration] = useState("15");
  const [lessonSummary, setLessonSummary] = useState("");
  const [lessonBody, setLessonBody] = useState("");
  const [lessonStreamUid, setLessonStreamUid] = useState("");
  const [lessonPreview, setLessonPreview] = useState(false);

  // Add attachment form (scoped to selected lesson)
  const [activeLessonId, setActiveLessonId] = useState<string | null>(null);
  const [attTitle, setAttTitle] = useState("");
  const [attFileName, setAttFileName] = useState("");
  const [attMime, setAttMime] = useState<(typeof ALLOWED_ATTACHMENT_MIME_TYPES)[number]>("application/pdf");

  // Assign staff form
  const [staffUserId, setStaffUserId] = useState("");
  const [staffRole, setStaffRole] = useState<"TEACHER" | "TEACHING_ASSISTANT">("TEACHER");

  const loadStudio = useCallback(async () => {
    const client = createApiClient(slug);
    try {
      const [t, curr] = await Promise.all([
        client.getCurrentTenant(slug),
        client.getCourseCurriculum(courseId, slug),
      ]);
      setTenant(t);
      setCurriculum(curr);
      setCourseTitle(curr.course.title);
      setCourseDesc(curr.course.description ?? "");
      setCourseCategory(curr.course.category ?? "");
      setCourseLevel(curr.course.level);
      setCourseDuration(
        curr.course.estimatedDurationMinutes ? String(curr.course.estimatedDurationMinutes) : "",
      );
      setCourseThumb(curr.course.thumbnailUrl ?? "");

      try {
        const userList = await client.listUsers(slug);
        setMembers(userList);
        if (!staffUserId && userList[0]) setStaffUserId(userList[0].userId);
      } catch {
        // Assigned teacher/TA may not have USERS_READ
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? `${err.code}: ${err.message}`
          : "Failed to load course curriculum",
      );
    }
  }, [slug, courseId, staffUserId]);

  useEffect(() => {
    void loadStudio();
  }, [loadStudio]);

  async function handleSaveDetails(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await createApiClient(slug).updateCourse(
        courseId,
        {
          title: courseTitle,
          description: courseDesc.trim() ? courseDesc.trim() : null,
          category: courseCategory.trim() ? courseCategory.trim() : null,
          level: courseLevel,
          estimatedDurationMinutes: courseDuration ? Number(courseDuration) : null,
          thumbnailUrl: courseThumb.trim() ? courseThumb.trim() : null,
        },
        slug,
      );
      setNotice("Course details updated.");
      await loadStudio();
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Update failed");
    }
  }

  async function handleStatusTransition(status: CourseStatus) {
    setError(null);
    setNotice(null);
    try {
      await createApiClient(slug).updateCourseStatus(courseId, { status }, slug);
      setNotice(`Course status changed to ${status}.`);
      await loadStudio();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Status transition failed",
      );
    }
  }

  async function handleAddModule(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await createApiClient(slug).createCourseModule(
        courseId,
        {
          title: newModTitle,
          description: newModDesc.trim() ? newModDesc.trim() : null,
          isPublished: true,
        },
        slug,
      );
      setNewModTitle("");
      setNewModDesc("");
      setNotice("Module added.");
      await loadStudio();
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Failed to add module");
    }
  }

  async function handleDeleteModule(moduleId: string) {
    setError(null);
    setNotice(null);
    try {
      await createApiClient(slug).deleteCourseModule(courseId, moduleId, slug);
      setNotice("Module deleted.");
      await loadStudio();
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Failed to delete module");
    }
  }

  async function handleMoveModule(index: number, direction: -1 | 1) {
    if (!curriculum) return;
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= curriculum.modules.length) return;
    const ids = curriculum.modules.map((m) => m.id);
    const [moved] = ids.splice(index, 1);
    if (!moved) return;
    ids.splice(targetIndex, 0, moved);
    setError(null);
    try {
      await createApiClient(slug).reorderCourseModules(courseId, { moduleIds: ids }, slug);
      await loadStudio();
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Reorder failed");
    }
  }

  async function handleAddLesson(e: React.FormEvent, moduleId: string) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await createApiClient(slug).createCourseLesson(
        courseId,
        moduleId,
        {
          title: lessonTitle,
          contentType: lessonType,
          summary: lessonSummary.trim() ? lessonSummary.trim() : null,
          bodyMarkdown: lessonBody.trim() ? lessonBody.trim() : null,
          durationMinutes: lessonDuration ? Number(lessonDuration) : null,
          isFreePreview: lessonPreview,
          ...(lessonStreamUid.trim()
            ? { videoProvider: "CLOUDFLARE_STREAM", streamVideoUid: lessonStreamUid.trim() }
            : {}),
        },
        slug,
      );
      setLessonTitle("");
      setLessonSummary("");
      setLessonBody("");
      setLessonStreamUid("");
      setLessonPreview(false);
      setActiveModId(null);
      setNotice("Lesson added.");
      await loadStudio();
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Failed to add lesson");
    }
  }

  async function handleDeleteLesson(lessonId: string) {
    setError(null);
    setNotice(null);
    try {
      await createApiClient(slug).deleteCourseLesson(courseId, lessonId, slug);
      setNotice("Lesson deleted.");
      await loadStudio();
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Failed to delete lesson");
    }
  }

  async function handleMoveLesson(moduleId: string, lessonIds: string[], index: number, direction: -1 | 1) {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= lessonIds.length) return;
    const nextIds = [...lessonIds];
    const [moved] = nextIds.splice(index, 1);
    if (!moved) return;
    nextIds.splice(targetIndex, 0, moved);
    setError(null);
    try {
      await createApiClient(slug).reorderCourseLessons(
        courseId,
        moduleId,
        { lessonIds: nextIds },
        slug,
      );
      await loadStudio();
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Lesson reorder failed");
    }
  }

  async function handleAddAttachment(e: React.FormEvent, lessonId: string) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const client = createApiClient(slug);
      const intent = await client.createMediaUploadIntent(
        courseId,
        {
          kind: attMime === "video/mp4" ? "VIDEO" : "ATTACHMENT",
          fileName: attFileName,
          mimeType: attMime,
          sizeBytes: 1024 * 256,
        },
        slug,
      );
      setLastUploadIntent(intent);
      await client.createLessonAttachment(
        courseId,
        lessonId,
        {
          title: attTitle,
          fileName: attFileName,
          mimeType: attMime,
          sizeBytes: 1024 * 256,
          storageProvider: intent.provider,
          storageKey: intent.storageKey,
        },
        slug,
      );
      setAttTitle("");
      setAttFileName("");
      setActiveLessonId(null);
      setNotice("Attachment registered with tenant-isolated storage key.");
      await loadStudio();
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Attachment failed");
    }
  }

  async function handleDeleteAttachment(lessonId: string, attachmentId: string) {
    setError(null);
    setNotice(null);
    try {
      await createApiClient(slug).deleteLessonAttachment(courseId, lessonId, attachmentId, slug);
      setNotice("Attachment removed.");
      await loadStudio();
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Remove failed");
    }
  }

  async function handleAssignStaff(e: React.FormEvent) {
    e.preventDefault();
    if (!staffUserId) return;
    setError(null);
    setNotice(null);
    try {
      await createApiClient(slug).assignCourseStaff(
        courseId,
        { userId: staffUserId, assignmentRole: staffRole },
        slug,
      );
      setNotice("Course staff assigned.");
      await loadStudio();
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Assign failed");
    }
  }

  async function handleRemoveStaff(userId: string) {
    setError(null);
    setNotice(null);
    try {
      await createApiClient(slug).removeCourseStaff(courseId, userId, slug);
      setNotice("Staff unassigned from course.");
      await loadStudio();
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Unassign failed");
    }
  }

  const course = curriculum?.course;

  return (
    <TenantShell slug={slug} tenant={tenant}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <Link
              href={`/t/${slug}/courses`}
              className="text-xs font-medium text-slate-500 hover:text-slate-900"
            >
              ← Back to Courses
            </Link>
            <div className="mt-1 flex items-center gap-3">
              <h2 className="text-xl font-bold text-slate-900">
                {course?.title ?? "Course Curriculum Studio"}
              </h2>
              {course && <Badge tone={statusTone(course.status)}>{course.status}</Badge>}
            </div>
          </div>

          {course && (
            <div className="flex flex-wrap gap-2">
              {course.status !== "PUBLISHED" && (
                <Button
                  type="button"
                  onClick={() => void handleStatusTransition("PUBLISHED")}
                  disabled={tenant?.status === "SOFT_FROZEN"}
                >
                  Publish Course
                </Button>
              )}
              {course.status !== "DRAFT" && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => void handleStatusTransition("DRAFT")}
                  disabled={tenant?.status === "SOFT_FROZEN"}
                >
                  Move to Draft
                </Button>
              )}
              {course.status !== "ARCHIVED" && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => void handleStatusTransition("ARCHIVED")}
                  disabled={tenant?.status === "SOFT_FROZEN"}
                >
                  Archive
                </Button>
              )}
            </div>
          )}
        </div>

        {error && <Alert tone="danger">{error}</Alert>}
        {notice && <Alert tone="success">{notice}</Alert>}
        {lastUploadIntent && (
          <Alert tone="info">
            Upload intent ready ({lastUploadIntent.provider}):{" "}
            <code className="font-mono text-xs">{lastUploadIntent.storageKey}</code>
          </Alert>
        )}

        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            <Card
              title="Curriculum Modules & Lessons"
              description="Organize modules, reorder content, attach Cloudflare Stream videos and R2 files."
            >
              <form onSubmit={handleAddModule} className="mb-6 grid gap-2 sm:grid-cols-3">
                <Input
                  required
                  placeholder="New module title (e.g. Week 1: Mechanics)"
                  value={newModTitle}
                  onChange={(e) => setNewModTitle(e.target.value)}
                />
                <Input
                  placeholder="Module summary (optional)"
                  value={newModDesc}
                  onChange={(e) => setNewModDesc(e.target.value)}
                />
                <Button type="submit" disabled={tenant?.status === "SOFT_FROZEN"}>
                  Add Module
                </Button>
              </form>

              {!curriculum || curriculum.modules.length === 0 ? (
                <EmptyState
                  title="No modules yet"
                  description="Add at least one module and one lesson before publishing this course."
                />
              ) : (
                <div className="space-y-4">
                  {curriculum.modules.map((mod, modIndex) => {
                    const lessonIds = mod.lessons.map((l) => l.id);
                    return (
                      <div
                        key={mod.id}
                        className="rounded-xl border border-slate-200 bg-slate-50/60 p-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h4 className="font-semibold text-slate-900">
                              {modIndex + 1}. {mod.title}
                            </h4>
                            {mod.description && (
                              <p className="text-xs text-slate-500">{mod.description}</p>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={modIndex === 0}
                              onClick={() => void handleMoveModule(modIndex, -1)}
                              className="px-2 py-1 text-xs"
                            >
                              ↑
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={modIndex === curriculum.modules.length - 1}
                              onClick={() => void handleMoveModule(modIndex, 1)}
                              className="px-2 py-1 text-xs"
                            >
                              ↓
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              onClick={() =>
                                setActiveModId(activeModId === mod.id ? null : mod.id)
                              }
                              className="px-2.5 py-1 text-xs"
                            >
                              + Lesson
                            </Button>
                            <Button
                              type="button"
                              variant="danger"
                              onClick={() => void handleDeleteModule(mod.id)}
                              className="px-2.5 py-1 text-xs"
                            >
                              Delete
                            </Button>
                          </div>
                        </div>

                        {activeModId === mod.id && (
                          <form
                            onSubmit={(e) => void handleAddLesson(e, mod.id)}
                            className="mt-4 space-y-2.5 rounded-lg border border-slate-200 bg-white p-3"
                          >
                            <div className="grid gap-2 sm:grid-cols-3">
                              <Input
                                required
                                placeholder="Lesson title"
                                value={lessonTitle}
                                onChange={(e) => setLessonTitle(e.target.value)}
                              />
                              <Select
                                value={lessonType}
                                onChange={(e) => setLessonType(e.target.value as LessonContentType)}
                              >
                                {LESSON_CONTENT_TYPES.map((t) => (
                                  <option key={t} value={t}>
                                    {t}
                                  </option>
                                ))}
                              </Select>
                              <Input
                                type="number"
                                min={1}
                                placeholder="Minutes"
                                value={lessonDuration}
                                onChange={(e) => setLessonDuration(e.target.value)}
                              />
                            </div>
                            <div className="grid gap-2 sm:grid-cols-2">
                              <Input
                                placeholder="Summary (optional)"
                                value={lessonSummary}
                                onChange={(e) => setLessonSummary(e.target.value)}
                              />
                              <Input
                                placeholder="Cloudflare Stream Video UID (optional)"
                                value={lessonStreamUid}
                                onChange={(e) => setLessonStreamUid(e.target.value)}
                              />
                            </div>
                            <Textarea
                              rows={2}
                              placeholder="Markdown notes / lesson body..."
                              value={lessonBody}
                              onChange={(e) => setLessonBody(e.target.value)}
                            />
                            <div className="flex items-center justify-between">
                              <label className="flex items-center gap-1.5 text-xs text-slate-700">
                                <input
                                  type="checkbox"
                                  checked={lessonPreview}
                                  onChange={(e) => setLessonPreview(e.target.checked)}
                                />
                                Free preview lesson
                              </label>
                              <Button type="submit" className="px-3 py-1.5 text-xs">
                                Save Lesson
                              </Button>
                            </div>
                          </form>
                        )}

                        <div className="mt-3 space-y-2">
                          {mod.lessons.length === 0 ? (
                            <p className="text-xs text-slate-400">No lessons in this module yet.</p>
                          ) : (
                            mod.lessons.map((lesson, lIdx) => (
                              <div
                                key={lesson.id}
                                className="rounded-lg border border-slate-200 bg-white p-3"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div>
                                    <div className="flex items-center gap-2">
                                      <span className="text-sm font-medium text-slate-900">
                                        {lesson.title}
                                      </span>
                                      <Badge tone="brand">{lesson.contentType}</Badge>
                                      {lesson.isFreePreview && <Badge tone="success">Preview</Badge>}
                                    </div>
                                    <p className="text-xs text-slate-500">
                                      {lesson.durationMinutes ? `${lesson.durationMinutes} min` : "Untimed"}
                                      {lesson.streamVideoUid
                                        ? ` · Stream UID: ${lesson.streamVideoUid}`
                                        : ""}
                                    </p>
                                  </div>

                                  <div className="flex gap-1.5">
                                    <Button
                                      type="button"
                                      variant="secondary"
                                      disabled={lIdx === 0}
                                      onClick={() =>
                                        void handleMoveLesson(mod.id, lessonIds, lIdx, -1)
                                      }
                                      className="px-2 py-1 text-xs"
                                    >
                                      ↑
                                    </Button>
                                    <Button
                                      type="button"
                                      variant="secondary"
                                      disabled={lIdx === mod.lessons.length - 1}
                                      onClick={() =>
                                        void handleMoveLesson(mod.id, lessonIds, lIdx, 1)
                                      }
                                      className="px-2 py-1 text-xs"
                                    >
                                      ↓
                                    </Button>
                                    <Button
                                      type="button"
                                      variant="secondary"
                                      onClick={() =>
                                        setActiveLessonId(
                                          activeLessonId === lesson.id ? null : lesson.id,
                                        )
                                      }
                                      className="px-2.5 py-1 text-xs"
                                    >
                                      + File
                                    </Button>
                                    <Button
                                      type="button"
                                      variant="danger"
                                      onClick={() => void handleDeleteLesson(lesson.id)}
                                      className="px-2.5 py-1 text-xs"
                                    >
                                      Delete
                                    </Button>
                                  </div>
                                </div>

                                {lesson.attachments.length > 0 && (
                                  <ul className="mt-2 space-y-1 border-t border-slate-100 pt-2">
                                    {lesson.attachments.map((att) => (
                                      <li
                                        key={att.id}
                                        className="flex items-center justify-between text-xs text-slate-600"
                                      >
                                        <span>
                                          📎 {att.title} (<code>{att.fileName}</code> ·{" "}
                                          {att.storageProvider})
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            void handleDeleteAttachment(lesson.id, att.id)
                                          }
                                          className="text-rose-600 hover:underline"
                                        >
                                          Remove
                                        </button>
                                      </li>
                                    ))}
                                  </ul>
                                )}

                                {activeLessonId === lesson.id && (
                                  <form
                                    onSubmit={(e) => void handleAddAttachment(e, lesson.id)}
                                    className="mt-3 grid gap-2 border-t border-slate-100 pt-3 sm:grid-cols-4"
                                  >
                                    <Input
                                      required
                                      placeholder="Attachment label"
                                      value={attTitle}
                                      onChange={(e) => setAttTitle(e.target.value)}
                                    />
                                    <Input
                                      required
                                      placeholder="worksheet.pdf"
                                      value={attFileName}
                                      onChange={(e) => setAttFileName(e.target.value)}
                                    />
                                    <Select
                                      value={attMime}
                                      onChange={(e) =>
                                        setAttMime(
                                          e.target
                                            .value as (typeof ALLOWED_ATTACHMENT_MIME_TYPES)[number],
                                        )
                                      }
                                    >
                                      {ALLOWED_ATTACHMENT_MIME_TYPES.map((m) => (
                                        <option key={m} value={m}>
                                          {m}
                                        </option>
                                      ))}
                                    </Select>
                                    <Button type="submit" className="px-3 py-1.5 text-xs">
                                      Attach
                                    </Button>
                                  </form>
                                )}
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          </div>

          <div className="space-y-6">
            <Card title="Course Metadata" description="Edit syllabus details and catalog fields.">
              <form onSubmit={handleSaveDetails} className="space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">Title</label>
                  <Input
                    required
                    value={courseTitle}
                    onChange={(e) => setCourseTitle(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">Category</label>
                  <Input
                    value={courseCategory}
                    onChange={(e) => setCourseCategory(e.target.value)}
                    placeholder="WAEC, JAMB, Coding..."
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-600">Level</label>
                    <Select
                      value={courseLevel}
                      onChange={(e) => setCourseLevel(e.target.value as CourseLevel)}
                    >
                      {COURSE_LEVELS.map((lv) => (
                        <option key={lv} value={lv}>
                          {lv}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-600">
                      Est. Minutes
                    </label>
                    <Input
                      type="number"
                      min={1}
                      value={courseDuration}
                      onChange={(e) => setCourseDuration(e.target.value)}
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Thumbnail URL
                  </label>
                  <Input
                    type="url"
                    value={courseThumb}
                    onChange={(e) => setCourseThumb(e.target.value)}
                    placeholder="https://cdn.example.com/thumb.png"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Description
                  </label>
                  <Textarea
                    rows={3}
                    value={courseDesc}
                    onChange={(e) => setCourseDesc(e.target.value)}
                  />
                </div>
                <Button
                  type="submit"
                  className="w-full"
                  disabled={tenant?.status === "SOFT_FROZEN"}
                >
                  Save Details
                </Button>
              </form>
            </Card>

            <Card
              title="Assigned Teachers & TAs"
              description="Per-course staff isolation scoped to this course."
            >
              {members.length > 0 && (
                <form onSubmit={handleAssignStaff} className="mb-4 space-y-2">
                  <Select value={staffUserId} onChange={(e) => setStaffUserId(e.target.value)}>
                    <option value="">Select member...</option>
                    {members.map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {m.fullName} ({m.email})
                      </option>
                    ))}
                  </Select>
                  <div className="flex gap-2">
                    <Select
                      value={staffRole}
                      onChange={(e) =>
                        setStaffRole(e.target.value as "TEACHER" | "TEACHING_ASSISTANT")
                      }
                    >
                      <option value="TEACHER">TEACHER</option>
                      <option value="TEACHING_ASSISTANT">TEACHING_ASSISTANT</option>
                    </Select>
                    <Button type="submit" disabled={tenant?.status === "SOFT_FROZEN"}>
                      Assign
                    </Button>
                  </div>
                </form>
              )}

              {!curriculum || curriculum.assignments.length === 0 ? (
                <p className="text-xs text-slate-500">No teachers or TAs assigned yet.</p>
              ) : (
                <ul className="space-y-2">
                  {curriculum.assignments.map((a) => (
                    <li
                      key={a.id}
                      className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-xs"
                    >
                      <div>
                        <div className="font-medium text-slate-900">{a.fullName}</div>
                        <div className="text-slate-500">{a.assignmentRole}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleRemoveStaff(a.userId)}
                        className="text-rose-600 hover:underline"
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      </div>
    </TenantShell>
  );
}
