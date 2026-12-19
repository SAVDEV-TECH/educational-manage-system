"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ApiClientError } from "@edu/api-client";
import type { LearnerDashboardView, TenantView } from "@edu/types";
import { Alert, Badge, Card, EmptyState, StatCard } from "@edu/ui";
import { createApiClient } from "@/lib/api";
import { TenantShell } from "@/components/TenantShell";

export default function LearnerDashboardPage() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;

  const [tenant, setTenant] = useState<TenantView | null>(null);
  const [dashboard, setDashboard] = useState<LearnerDashboardView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const client = createApiClient(slug);

    async function load() {
      try {
        const [t, d] = await Promise.all([
          client.getCurrentTenant(slug),
          client.getLearningDashboard(slug),
        ]);
        if (!active) return;
        setTenant(t);
        setDashboard(d);
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof ApiClientError
            ? `${err.code}: ${err.message}`
            : "Failed to load learning dashboard",
        );
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [slug]);

  return (
    <TenantShell slug={slug} tenant={tenant}>
      <div className="space-y-6">
        {error && <Alert tone="danger">{error}</Alert>}

        {dashboard && (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard label="Active Courses" value={dashboard.summary.activeEnrolments} />
              <StatCard label="Completed Courses" value={dashboard.summary.completedCourses} />
              <StatCard
                label="Lessons Completed"
                value={dashboard.summary.totalLessonsCompleted}
              />
              <StatCard
                label="Study Time"
                value={`${dashboard.summary.totalWatchMinutes} min`}
              />
            </div>

            <Card
              title="My Enrolled Courses"
              description="Continue where you left off. Active paid courses remain accessible even during institution grace periods."
            >
              {dashboard.enrolledCourses.length === 0 ? (
                <EmptyState
                  title="No active course enrolments yet"
                  description="Browse a published course preview below or unlock full access in Packages & Checkout."
                />
              ) : (
                <div className="grid gap-4 md:grid-cols-2">
                  {dashboard.enrolledCourses.map((c) => (
                    <div
                      key={c.courseId}
                      className="flex flex-col justify-between rounded-xl border border-slate-200 p-4"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h4 className="font-semibold text-slate-900">{c.courseTitle}</h4>
                            <p className="text-xs text-slate-500">
                              {c.category ? `${c.category} · ` : ""}
                              {c.level} · Expires {new Date(c.expiresAt).toLocaleDateString()}
                            </p>
                          </div>
                          <Badge tone={c.enrolmentStatus === "ACTIVE" ? "success" : "danger"}>
                            {c.enrolmentStatus}
                          </Badge>
                        </div>

                        <div className="mt-4">
                          <div className="flex items-center justify-between text-xs text-slate-600">
                            <span>
                              {c.completedLessons} / {c.totalLessons} lessons
                            </span>
                            <span className="font-semibold">{c.completionPercent}%</span>
                          </div>
                          <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full bg-slate-900 transition-all"
                              style={{ width: `${c.completionPercent}%` }}
                            />
                          </div>
                        </div>

                        {c.nextLessonTitle && (
                          <p className="mt-2.5 text-xs text-slate-500">
                            Next up: <span className="font-medium text-slate-700">{c.nextLessonTitle}</span>
                          </p>
                        )}
                      </div>

                      <div className="mt-4 flex items-center justify-end border-t border-slate-100 pt-3">
                        <Link
                          href={`/t/${slug}/learn/${c.courseId}`}
                          className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                        >
                          {c.completionPercent > 0 ? "Continue Learning" : "Start Course"}
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card
              title="Published Course Catalog"
              description="Preview free lessons or enroll via Learning Packages."
            >
              {dashboard.publishedCatalog.length === 0 ? (
                <EmptyState title="No published courses in this institution yet" />
              ) : (
                <div className="grid gap-4 md:grid-cols-2">
                  {dashboard.publishedCatalog.map((c) => (
                    <div
                      key={c.id}
                      className="flex flex-col justify-between rounded-xl border border-slate-200 p-4"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <h4 className="font-semibold text-slate-900">{c.title}</h4>
                          <div className="flex gap-1">
                            {c.isEnrolled && <Badge tone="success">Enrolled</Badge>}
                            {c.hasFreePreview && <Badge tone="brand">Free Preview</Badge>}
                          </div>
                        </div>
                        {c.description && (
                          <p className="mt-1.5 line-clamp-2 text-sm text-slate-600">
                            {c.description}
                          </p>
                        )}
                      </div>
                      <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                        <span className="text-xs text-slate-500">
                          {c.moduleCount} modules · {c.lessonCount} lessons
                        </span>
                        <div className="flex gap-2">
                          <Link
                            href={`/t/${slug}/learn/${c.id}`}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            {c.isEnrolled ? "Open Course" : "View Syllabus"}
                          </Link>
                          {!c.isEnrolled && (
                            <Link
                              href={`/t/${slug}/packages`}
                              className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                            >
                              Unlock via Package
                            </Link>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </>
        )}
      </div>
    </TenantShell>
  );
}
