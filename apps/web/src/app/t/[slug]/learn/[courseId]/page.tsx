"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ApiClientError } from "@edu/api-client";
import type {
  LearnerCourseDetailView,
  LearnerLessonView,
  SignedPlaybackView,
  TenantView,
} from "@edu/types";
import { Alert, Badge, Button, Card, EmptyState } from "@edu/ui";
import { createApiClient } from "@/lib/api";
import { TenantShell } from "@/components/TenantShell";

export default function LearnerCoursePlayerPage() {
  const params = useParams<{ slug: string; courseId: string }>();
  const slug = params.slug;
  const courseId = params.courseId;

  const [tenant, setTenant] = useState<TenantView | null>(null);
  const [detail, setDetail] = useState<LearnerCourseDetailView | null>(null);
  const [selectedLesson, setSelectedLesson] = useState<LearnerLessonView | null>(null);
  const [playback, setPlayback] = useState<SignedPlaybackView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loadingPlayback, setLoadingPlayback] = useState(false);

  const loadCourse = useCallback(async () => {
    const client = createApiClient(slug);
    try {
      const [t, c] = await Promise.all([
        client.getCurrentTenant(slug),
        client.getLearnerCourse(courseId, slug),
      ]);
      setTenant(t);
      setDetail(c);
      return c;
    } catch (err) {
      setError(
        err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Unable to load course",
      );
      return null;
    }
  }, [slug, courseId]);

  const openLesson = useCallback(
    async (lesson: LearnerLessonView) => {
      setSelectedLesson(lesson);
      setPlayback(null);
      setError(null);
      setNotice(null);
      if (lesson.locked) return;

      setLoadingPlayback(true);
      try {
        const res = await createApiClient(slug).requestLessonPlayback(courseId, lesson.id, slug);
        setPlayback(res);
      } catch (err) {
        setError(
          err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Playback request failed",
        );
      } finally {
        setLoadingPlayback(false);
      }
    },
    [slug, courseId],
  );

  useEffect(() => {
    void (async () => {
      const c = await loadCourse();
      if (!c) return;
      const firstUnlocked = c.modules.flatMap((m) => m.lessons).find((l) => !l.locked);
      if (firstUnlocked) {
        await openLesson(firstUnlocked);
      }
    })();
  }, [loadCourse, openLesson]);

  async function handleToggleComplete(lesson: LearnerLessonView, completed: boolean) {
    setError(null);
    setNotice(null);
    try {
      const res = await createApiClient(slug).updateLessonProgress(
        courseId,
        lesson.id,
        {
          completed,
          watchedSeconds: (lesson.durationMinutes ?? 10) * 60,
        },
        slug,
      );
      setNotice(
        completed
          ? `Marked "${lesson.title}" complete (${res.courseSummary.completionPercent}% course completion).`
          : `Marked "${lesson.title}" in progress.`,
      );
      const updated = await loadCourse();
      if (updated) {
        const refreshed = updated.modules
          .flatMap((m) => m.lessons)
          .find((l) => l.id === lesson.id);
        if (refreshed) setSelectedLesson(refreshed);
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Failed to save progress",
      );
    }
  }

  return (
    <TenantShell slug={slug} tenant={tenant}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <Link
              href={`/t/${slug}/learn`}
              className="text-xs font-medium text-slate-500 hover:text-slate-900"
            >
              ← Back to My Learning
            </Link>
            <div className="mt-1 flex items-center gap-2.5">
              <h2 className="text-xl font-bold text-slate-900">
                {detail?.course.title ?? "Course Player"}
              </h2>
              {detail && (
                <Badge tone={detail.hasActiveAccess ? "success" : "warning"}>
                  {detail.accessSource === "ENROLMENT"
                    ? "Enrolled"
                    : detail.accessSource === "STAFF"
                      ? "Staff Preview"
                      : "Free Preview Only"}
                </Badge>
              )}
            </div>
          </div>

          {detail && !detail.hasActiveAccess && (
            <Link
              href={`/t/${slug}/packages`}
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
            >
              Unlock Full Course
            </Link>
          )}
        </div>

        {error && <Alert tone="danger">{error}</Alert>}
        {notice && <Alert tone="success">{notice}</Alert>}

        {detail && (
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="space-y-4">
              <Card title="Course Progress">
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span>
                    {detail.progress.completedLessons} / {detail.progress.totalLessons} lessons
                  </span>
                  <span className="font-semibold">{detail.progress.completionPercent}%</span>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-slate-900 transition-all"
                    style={{ width: `${detail.progress.completionPercent}%` }}
                  />
                </div>
              </Card>

              <Card title="Syllabus">
                {detail.modules.length === 0 ? (
                  <EmptyState title="No published modules yet" />
                ) : (
                  <div className="space-y-4">
                    {detail.modules.map((mod, mIdx) => (
                      <div key={mod.id}>
                        <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                          {mIdx + 1}. {mod.title}
                        </h4>
                        <ul className="mt-1.5 space-y-1">
                          {mod.lessons.map((l) => {
                            const active = selectedLesson?.id === l.id;
                            const done = l.progress?.status === "COMPLETED";
                            return (
                              <li key={l.id}>
                                <button
                                  type="button"
                                  onClick={() => void openLesson(l)}
                                  className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition ${
                                    active
                                      ? "bg-slate-900 text-white"
                                      : "text-slate-700 hover:bg-slate-100"
                                  }`}
                                >
                                  <span className="truncate">
                                    {l.locked ? "🔒 " : done ? "✓ " : "○ "}
                                    {l.title}
                                  </span>
                                  {l.isFreePreview && !detail.hasActiveAccess && (
                                    <span className="ml-2 shrink-0 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700">
                                      Preview
                                    </span>
                                  )}
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>

            <div className="lg:col-span-2">
              {!selectedLesson ? (
                <Card title="Select a lesson">
                  <p className="text-sm text-slate-500">
                    Choose an unlocked lesson from the syllabus to begin.
                  </p>
                </Card>
              ) : selectedLesson.locked ? (
                <Card
                  title={selectedLesson.title}
                  description="This lesson requires an active learning package entitlement."
                >
                  <Alert tone="warning">
                    Purchase a learning package containing <strong>{detail.course.title}</strong> to
                    unlock video streaming, downloadable resources, and progress tracking.
                  </Alert>
                  <div className="mt-4">
                    <Link
                      href={`/t/${slug}/packages`}
                      className="inline-flex rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
                    >
                      View Learning Packages
                    </Link>
                  </div>
                </Card>
              ) : (
                <Card
                  title={selectedLesson.title}
                  description={`${selectedLesson.contentType}${selectedLesson.durationMinutes ? ` · ${selectedLesson.durationMinutes} min` : ""}`}
                >
                  {loadingPlayback ? (
                    <p className="text-sm text-slate-500">Issuing signed lesson playback session...</p>
                  ) : (
                    <div className="space-y-5">
                      {playback?.playbackUrl && (
                        <div className="rounded-xl border border-slate-200 bg-slate-950 p-5 text-white">
                          <div className="flex items-center justify-between text-xs text-slate-300">
                            <span>Signed Stream ({playback.videoProvider})</span>
                            <span>Watermarked for {playback.watermarkedFor}</span>
                          </div>
                          <p className="mt-3 break-all font-mono text-xs text-emerald-300">
                            {playback.playbackUrl}
                          </p>
                          <p className="mt-2 text-[11px] text-slate-400">
                            Token expires at {new Date(playback.expiresAt).toLocaleTimeString()}
                          </p>
                        </div>
                      )}

                      {playback?.bodyMarkdown && (
                        <div className="rounded-lg border border-slate-100 bg-slate-50 p-4 text-sm whitespace-pre-wrap text-slate-800">
                          {playback.bodyMarkdown}
                        </div>
                      )}

                      {playback && playback.attachments.length > 0 && (
                        <div>
                          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                            Signed Lesson Resources
                          </h4>
                          <ul className="mt-2 space-y-1.5">
                            {playback.attachments.map((att) => (
                              <li
                                key={att.id}
                                className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs"
                              >
                                <span className="font-medium text-slate-800">
                                  📎 {att.title} ({att.fileName})
                                </span>
                                <a
                                  href={att.downloadUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="font-medium text-indigo-600 hover:underline"
                                >
                                  Signed Download
                                </a>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {detail.hasActiveAccess && (
                        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                          <span className="text-xs text-slate-500">
                            Status:{" "}
                            <strong>{selectedLesson.progress?.status ?? "NOT_STARTED"}</strong>
                          </span>
                          <div className="flex gap-2">
                            {selectedLesson.progress?.status === "COMPLETED" ? (
                              <Button
                                type="button"
                                variant="secondary"
                                onClick={() => void handleToggleComplete(selectedLesson, false)}
                              >
                                Mark In Progress
                              </Button>
                            ) : (
                              <Button
                                type="button"
                                onClick={() => void handleToggleComplete(selectedLesson, true)}
                              >
                                Mark Lesson Complete
                              </Button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </Card>
              )}
            </div>
          </div>
        )}
      </div>
    </TenantShell>
  );
}
