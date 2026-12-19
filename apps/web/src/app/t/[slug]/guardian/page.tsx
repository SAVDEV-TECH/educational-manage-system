"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { ApiClientError } from "@edu/api-client";
import type { GuardianChildOverviewView, LinkedChildView, TenantView } from "@edu/types";
import { Alert, Badge, Card, EmptyState, Select, StatCard } from "@edu/ui";
import { createApiClient } from "@/lib/api";
import { TenantShell } from "@/components/TenantShell";

export default function GuardianPortalPage() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;

  const [tenant, setTenant] = useState<TenantView | null>(null);
  const [children, setChildren] = useState<LinkedChildView[]>([]);
  const [selectedChildId, setSelectedChildId] = useState<string>("");
  const [overview, setOverview] = useState<GuardianChildOverviewView | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadChildOverview = useCallback(
    async (childId: string) => {
      if (!childId) return;
      setError(null);
      try {
        const res = await createApiClient(slug).getGuardianChildOverview(childId, slug);
        setOverview(res);
      } catch (err) {
        setError(
          err instanceof ApiClientError
            ? `${err.code}: ${err.message}`
            : "Unable to load child learning progress",
        );
      }
    },
    [slug],
  );

  useEffect(() => {
    let active = true;
    const client = createApiClient(slug);

    async function load() {
      try {
        const [t, list] = await Promise.all([
          client.getCurrentTenant(slug),
          client.listMyChildren(slug),
        ]);
        if (!active) return;
        setTenant(t);
        setChildren(list);
        if (list[0]) {
          setSelectedChildId(list[0].childUserId);
          await loadChildOverview(list[0].childUserId);
        }
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof ApiClientError
            ? `${err.code}: ${err.message}`
            : "Parent / Guardian role required to access child oversight.",
        );
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [slug, loadChildOverview]);

  return (
    <TenantShell slug={slug} tenant={tenant}>
      <div className="space-y-6">
        {error && <Alert tone="danger">{error}</Alert>}

        <Card
          title="Parent / Guardian Oversight"
          description="Monitor linked learners' package entitlements, course completion, and recent study activity."
        >
          {children.length === 0 ? (
            <EmptyState
              title="No linked learners found"
              description="Ask your institution administrator to link your guardian account to your child."
            />
          ) : (
            <div className="max-w-sm">
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Select Linked Learner
              </label>
              <Select
                value={selectedChildId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedChildId(id);
                  void loadChildOverview(id);
                }}
              >
                {children.map((c) => (
                  <option key={c.childUserId} value={c.childUserId}>
                    {c.fullName} ({c.email}) — {c.relationship}
                  </option>
                ))}
              </Select>
            </div>
          )}
        </Card>

        {overview && (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                label="Active Packages"
                value={overview.summary.activeEntitlements}
              />
              <StatCard label="Active Courses" value={overview.summary.activeCourses} />
              <StatCard
                label="Lessons Completed"
                value={overview.summary.totalLessonsCompleted}
                hint={`${overview.summary.completedCourses} course(s) completed`}
              />
              <StatCard
                label="Total Study Time"
                value={`${overview.summary.totalWatchMinutes} min`}
              />
            </div>

            <div className="grid gap-6 md:grid-cols-2">
              <Card title="Course Progress">
                {overview.courses.length === 0 ? (
                  <p className="text-sm text-slate-500">No enrolled courses yet.</p>
                ) : (
                  <div className="space-y-3">
                    {overview.courses.map((c) => (
                      <div key={c.courseId} className="rounded-lg border border-slate-100 p-3">
                        <div className="flex items-center justify-between text-sm">
                          <span className="font-medium text-slate-900">{c.courseTitle}</span>
                          <Badge tone={c.enrolmentStatus === "ACTIVE" ? "success" : "danger"}>
                            {c.completionPercent}%
                          </Badge>
                        </div>
                        <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full rounded-full bg-indigo-600"
                            style={{ width: `${c.completionPercent}%` }}
                          />
                        </div>
                        <p className="mt-1 text-xs text-slate-500">
                          {c.completedLessons} / {c.totalLessons} lessons · Expires{" "}
                          {new Date(c.expiresAt).toLocaleDateString()}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card title="Recent Study Activity & Entitlements">
                {overview.recentActivity.length === 0 ? (
                  <p className="text-sm text-slate-500">No recent lesson activity recorded.</p>
                ) : (
                  <ul className="space-y-2">
                    {overview.recentActivity.map((act) => (
                      <li
                        key={`${act.lessonId}-${act.lastAccessedAt}`}
                        className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-xs"
                      >
                        <div>
                          <div className="font-medium text-slate-900">{act.lessonTitle}</div>
                          <div className="text-slate-500">{act.courseTitle}</div>
                        </div>
                        <Badge tone={act.status === "COMPLETED" ? "success" : "brand"}>
                          {act.status}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>
          </>
        )}
      </div>
    </TenantShell>
  );
}
