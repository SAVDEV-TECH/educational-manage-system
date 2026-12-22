"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { ApiClientError } from "@edu/api-client";
import type {
  GuardianActivityTimelineItemView,
  GuardianChildOverviewView,
  GuardianPerformanceBand,
  LinkedChildView,
  TenantView,
} from "@edu/types";
import { Alert, Badge, Button, Card, EmptyState, Select, StatCard } from "@edu/ui";
import { createApiClient } from "@/lib/api";
import { TenantShell } from "@/components/TenantShell";
import {
  IconAward,
  IconBook,
  IconChart,
  IconClipboard,
  IconHeart,
  IconWallet,
} from "@/components/Icons";

type ActiveTab = "overview" | "grades" | "courses" | "credentials";
type TimelineFilter = "ALL" | GuardianActivityTimelineItemView["category"];

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatShortDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatNaira(kobo: number): string {
  return `₦${(kobo / 100).toLocaleString("en-NG", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

function performanceBandMeta(band: GuardianPerformanceBand): {
  label: string;
  tone: "success" | "brand" | "warning" | "danger" | "neutral";
  barClass: string;
} {
  switch (band) {
    case "EXCELLENT":
      return { label: "Excellent Standing", tone: "success", barClass: "bg-emerald-500" };
    case "GOOD":
      return { label: "Good Standing", tone: "brand", barClass: "bg-indigo-600" };
    case "NEEDS_ATTENTION":
      return { label: "Needs Attention", tone: "danger", barClass: "bg-rose-500" };
    default:
      return { label: "No Graded Exams Yet", tone: "neutral", barClass: "bg-slate-400" };
  }
}

function categoryIcon(category: GuardianActivityTimelineItemView["category"]) {
  switch (category) {
    case "LESSON":
      return <IconBook size={15} />;
    case "ASSESSMENT":
      return <IconClipboard size={15} />;
    case "CERTIFICATE":
      return <IconAward size={15} />;
    case "PAYMENT":
      return <IconWallet size={15} />;
  }
}

export default function GuardianPortalPage() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;

  const [tenant, setTenant] = useState<TenantView | null>(null);
  const [children, setChildren] = useState<LinkedChildView[]>([]);
  const [selectedChildId, setSelectedChildId] = useState<string>("");
  const [overview, setOverview] = useState<GuardianChildOverviewView | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>("overview");
  const [timelineFilter, setTimelineFilter] = useState<TimelineFilter>("ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadChildOverview = useCallback(
    async (childId: string) => {
      if (!childId) return;
      setError(null);
      setLoading(true);
      try {
        const res = await createApiClient(slug).getGuardianChildOverview(childId, slug);
        setOverview(res);
      } catch (err) {
        setError(
          err instanceof ApiClientError
            ? `${err.code}: ${err.message}`
            : "Unable to load child learning progress and performance",
        );
      } finally {
        setLoading(false);
      }
    },
    [slug],
  );

  useEffect(() => {
    let active = true;
    const client = createApiClient(slug);

    async function load() {
      setLoading(true);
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
        } else {
          setLoading(false);
        }
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof ApiClientError
            ? `${err.code}: ${err.message}`
            : "Parent / Guardian role required to access child oversight.",
        );
        setLoading(false);
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [slug, loadChildOverview]);

  const filteredTimeline = useMemo(() => {
    if (!overview) return [];
    if (timelineFilter === "ALL") return overview.activityTimeline;
    return overview.activityTimeline.filter((item) => item.category === timelineFilter);
  }, [overview, timelineFilter]);

  const bandMeta = overview ? performanceBandMeta(overview.performance.performanceBand) : null;

  return (
    <TenantShell slug={slug} tenant={tenant}>
      <div className="space-y-6">
        {error && <Alert tone="danger">{error}</Alert>}

        {/* Top Learner Selector & Report Controls */}
        <Card
          title="Parent / Guardian Oversight & Performance Tracker"
          description="Monitor your child's live learning activity, quiz & exam grades, teacher feedback, certificates, and package billing."
          action={
            overview && (
              <div className="flex flex-wrap items-center gap-2 print:hidden">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => void loadChildOverview(selectedChildId)}
                >
                  Refresh
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => window.print()}
                >
                  Print Report Card
                </Button>
              </div>
            )
          }
        >
          {children.length === 0 ? (
            <EmptyState
              icon={<IconHeart size={20} />}
              title="No linked learners found"
              description="Ask your institution administrator to link your guardian account to your child under Administration → Guardians."
            />
          ) : (
            <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
              <div className="w-full max-w-md">
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Linked Learner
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

              {overview && bandMeta && (
                <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-2.5">
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Academic Standing
                    </div>
                    <div className="mt-0.5 flex items-center gap-2">
                      <Badge tone={bandMeta.tone}>{bandMeta.label}</Badge>
                      {overview.performance.pendingGradingCount > 0 && (
                        <Badge tone="warning">
                          {overview.performance.pendingGradingCount} Pending Review
                        </Badge>
                      )}
                    </div>
                  </div>
                  <div className="h-7 w-px bg-slate-200" />
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Last Active
                    </div>
                    <div className="mt-0.5 text-xs font-semibold text-slate-800">
                      {overview.summary.lastActiveAt
                        ? formatDateTime(overview.summary.lastActiveAt)
                        : "No activity recorded yet"}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </Card>

        {loading && !overview && (
          <Card>
            <p className="py-6 text-center text-sm text-slate-500">
              Loading student performance report…
            </p>
          </Card>
        )}

        {overview && (
          <>
            {/* Executive KPI Strip */}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <StatCard
                label="Academic Average"
                value={
                  overview.performance.averageScorePercent !== null
                    ? `${overview.performance.averageScorePercent}%`
                    : "—"
                }
                hint={
                  overview.performance.gradedAttempts > 0
                    ? `${overview.performance.passRatePercent ?? 0}% pass rate · ${overview.performance.gradedAttempts} graded`
                    : "No graded assessments yet"
                }
                accent={
                  overview.performance.performanceBand === "EXCELLENT"
                    ? "emerald"
                    : overview.performance.performanceBand === "NEEDS_ATTENTION"
                      ? "rose"
                      : "indigo"
                }
              />
              <StatCard
                label="Lessons Completed"
                value={overview.summary.totalLessonsCompleted}
                hint={`${overview.summary.activeCourses} active · ${overview.summary.completedCourses} finished course(s)`}
                accent="indigo"
              />
              <StatCard
                label="Total Study Time"
                value={`${overview.summary.totalWatchMinutes} min`}
                hint="Recorded across all courses"
                accent="slate"
              />
              <StatCard
                label="Certificates Earned"
                value={overview.summary.certificatesEarned}
                hint="Verified credentials"
                accent="emerald"
              />
              <StatCard
                label="Active Packages"
                value={overview.summary.activeEntitlements}
                hint={`${overview.payments.length} payment record(s)`}
                accent="amber"
              />
            </div>

            {/* Section Navigation Tabs */}
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3 print:hidden">
              {(
                [
                  { id: "overview", label: "Overview & Live Activity" },
                  {
                    id: "grades",
                    label: `Grades & Assessments (${overview.assessments.length})`,
                  },
                  { id: "courses", label: `Courses & Study Log (${overview.courses.length})` },
                  {
                    id: "credentials",
                    label: `Certificates & Billing (${overview.certificates.length + overview.entitlements.length})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                    activeTab === tab.id
                      ? "bg-slate-900 text-white shadow-sm"
                      : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50 hover:text-slate-900"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* TAB 1: OVERVIEW & LIVE ACTIVITY */}
            {activeTab === "overview" && (
              <div className="space-y-6">
                {/* Performance Summary Strip */}
                {overview.performance.gradedAttempts > 0 && (
                  <Card
                    title="Academic Performance Breakdown"
                    description={`Summary of ${overview.child.fullName}'s graded quizzes, assignments, and exams.`}
                  >
                    <div className="grid gap-4 sm:grid-cols-4">
                      <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5">
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          Average Score
                        </div>
                        <div className="mt-1 text-2xl font-bold text-slate-900">
                          {overview.performance.averageScorePercent}%
                        </div>
                      </div>
                      <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5">
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          Highest Score
                        </div>
                        <div className="mt-1 text-2xl font-bold text-emerald-700">
                          {overview.performance.highestScorePercent}%
                        </div>
                      </div>
                      <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5">
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          Lowest Score
                        </div>
                        <div className="mt-1 text-2xl font-bold text-slate-900">
                          {overview.performance.lowestScorePercent}%
                        </div>
                      </div>
                      <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5">
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          Assessments Passed
                        </div>
                        <div className="mt-1 text-2xl font-bold text-indigo-700">
                          {overview.performance.passedAttempts} / {overview.performance.gradedAttempts}
                        </div>
                      </div>
                    </div>
                  </Card>
                )}

                <div className="grid gap-6 lg:grid-cols-12">
                  {/* Unified Live Activity Timeline */}
                  <div className="lg:col-span-7">
                    <Card
                      title="Live Activity Feed"
                      description={`Everything ${overview.child.fullName} has been doing across lessons, exams, certificates, and packages.`}
                      action={
                        <div className="flex flex-wrap gap-1 print:hidden">
                          {(
                            [
                              { id: "ALL", label: "All" },
                              { id: "LESSON", label: "Lessons" },
                              { id: "ASSESSMENT", label: "Assessments" },
                              { id: "CERTIFICATE", label: "Certs" },
                              { id: "PAYMENT", label: "Billing" },
                            ] as const
                          ).map((f) => (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() => setTimelineFilter(f.id)}
                              className={`rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                                timelineFilter === f.id
                                  ? "bg-indigo-600 text-white"
                                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                              }`}
                            >
                              {f.label}
                            </button>
                          ))}
                        </div>
                      }
                    >
                      {filteredTimeline.length === 0 ? (
                        <EmptyState
                          icon={<IconChart size={20} />}
                          title="No activity recorded yet"
                          description="As soon as your child watches a lesson, takes a quiz, or earns a certificate, every event will appear here in real time."
                        />
                      ) : (
                        <ul className="space-y-2.5">
                          {filteredTimeline.map((item) => (
                            <li
                              key={item.id}
                              className="flex items-start justify-between gap-3 rounded-xl border border-slate-200/80 bg-white p-3.5 transition hover:border-slate-300"
                            >
                              <div className="flex min-w-0 items-start gap-3">
                                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                                  {categoryIcon(item.category)}
                                </span>
                                <div className="min-w-0">
                                  <div className="text-sm font-semibold text-slate-900">
                                    {item.title}
                                  </div>
                                  <div className="mt-0.5 text-xs text-slate-500">
                                    {item.subtitle}
                                  </div>
                                  <div className="mt-1 text-[11px] text-slate-400">
                                    {formatDateTime(item.occurredAt)}
                                  </div>
                                </div>
                              </div>
                              <Badge tone={item.tone}>{item.badge}</Badge>
                            </li>
                          ))}
                        </ul>
                      )}
                    </Card>
                  </div>

                  {/* Right Column: Course Progress & Recent Grades */}
                  <div className="space-y-6 lg:col-span-5">
                    <Card
                      title="Course Progress"
                      description="Completion across enrolled subjects."
                    >
                      {overview.courses.length === 0 ? (
                        <p className="text-sm text-slate-500">No enrolled courses yet.</p>
                      ) : (
                        <div className="space-y-3">
                          {overview.courses.map((c) => (
                            <div
                              key={c.courseId}
                              className="rounded-xl border border-slate-200/80 p-3.5"
                            >
                              <div className="flex items-center justify-between gap-2 text-sm">
                                <span className="font-semibold text-slate-900">
                                  {c.courseTitle}
                                </span>
                                <Badge tone={c.enrolmentStatus === "ACTIVE" ? "success" : "danger"}>
                                  {c.completionPercent}%
                                </Badge>
                              </div>
                              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                                <div
                                  className="h-full rounded-full bg-indigo-600 transition-all"
                                  style={{ width: `${c.completionPercent}%` }}
                                />
                              </div>
                              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-xs text-slate-500">
                                <span>
                                  {c.completedLessons} / {c.totalLessons} lessons
                                </span>
                                <span>Expires {formatShortDate(c.expiresAt)}</span>
                              </div>
                              {c.nextLessonTitle && c.completionPercent < 100 && (
                                <p className="mt-1 text-[11px] text-indigo-700">
                                  Next lesson: {c.nextLessonTitle}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </Card>

                    <Card
                      title="Recent Exam & Quiz Results"
                      description="Latest graded and submitted attempts."
                      action={
                        overview.assessments.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setActiveTab("grades")}
                            className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 print:hidden"
                          >
                            View all →
                          </button>
                        )
                      }
                    >
                      {overview.assessments.length === 0 ? (
                        <p className="text-sm text-slate-500">
                          No quizzes, exams, or assignments attempted yet.
                        </p>
                      ) : (
                        <div className="space-y-2.5">
                          {overview.assessments.slice(0, 5).map((att) => (
                            <div
                              key={att.attemptId}
                              className="rounded-xl border border-slate-200/80 p-3"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="truncate text-sm font-semibold text-slate-900">
                                    {att.assessmentTitle}
                                  </div>
                                  <div className="text-xs text-slate-500">
                                    {att.courseTitle} · {att.kind} · Attempt #{att.attemptNumber}
                                  </div>
                                </div>
                                {att.status === "GRADED" ? (
                                  <Badge tone={att.passed ? "success" : "danger"}>
                                    {att.scorePercent}% · {att.passed ? "PASS" : "FAIL"}
                                  </Badge>
                                ) : att.status === "SUBMITTED_PENDING_GRADE" ? (
                                  <Badge tone="warning">PENDING GRADE</Badge>
                                ) : (
                                  <Badge tone="brand">IN PROGRESS</Badge>
                                )}
                              </div>
                              {att.feedback && (
                                <p className="mt-2 rounded-lg bg-indigo-50/70 px-2.5 py-1.5 text-xs text-indigo-950">
                                  <span className="font-semibold">Teacher Feedback:</span>{" "}
                                  {att.feedback}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </Card>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: FULL GRADES & ASSESSMENTS */}
            {activeTab === "grades" && (
              <Card
                title={`Assessment Performance Report — ${overview.child.fullName}`}
                description="Complete record of every quiz, assignment, and exam attempt, including scores, pass thresholds, and teacher comments."
              >
                {overview.assessments.length === 0 ? (
                  <EmptyState
                    icon={<IconClipboard size={20} />}
                    title="No assessments attempted yet"
                    description="Once your child starts or completes any quiz, assignment, or exam, their scores and teacher feedback will appear here."
                  />
                ) : (
                  <div className="space-y-3">
                    {overview.assessments.map((att) => (
                      <div
                        key={att.attemptId}
                        className="rounded-xl border border-slate-200/80 bg-white p-4"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <h4 className="text-sm font-bold text-slate-900">
                                {att.assessmentTitle}
                              </h4>
                              <Badge tone="neutral">{att.kind}</Badge>
                              <span className="text-xs text-slate-500">
                                Attempt #{att.attemptNumber}
                              </span>
                            </div>
                            <p className="mt-0.5 text-xs text-slate-500">{att.courseTitle}</p>
                          </div>

                          <div className="flex items-center gap-2">
                            {att.status === "GRADED" ? (
                              <Badge tone={att.passed ? "success" : "danger"}>
                                {att.scorePercent}% ({att.earnedPoints}/{att.totalPoints} pts) ·{" "}
                                {att.passed ? "PASSED" : "DID NOT PASS"}
                              </Badge>
                            ) : att.status === "SUBMITTED_PENDING_GRADE" ? (
                              <Badge tone="warning">SUBMITTED — AWAITING TEACHER GRADE</Badge>
                            ) : (
                              <Badge tone="brand">IN PROGRESS</Badge>
                            )}
                          </div>
                        </div>

                        {att.status === "GRADED" && (
                          <div className="mt-3">
                            <div className="mb-1 flex justify-between text-[11px] text-slate-500">
                              <span>Score: {att.scorePercent}%</span>
                              <span>Pass mark: {att.passScorePercent}%</span>
                            </div>
                            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                              <div
                                className={`h-full rounded-full ${
                                  att.passed ? "bg-emerald-500" : "bg-rose-500"
                                }`}
                                style={{ width: `${Math.min(100, att.scorePercent)}%` }}
                              />
                            </div>
                          </div>
                        )}

                        {att.feedback && (
                          <div className="mt-3 rounded-lg border border-indigo-100 bg-indigo-50/70 px-3 py-2 text-xs text-indigo-950">
                            <span className="font-semibold">Teacher Feedback:</span> {att.feedback}
                          </div>
                        )}

                        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[11px] text-slate-400">
                          <span>Started: {formatDateTime(att.startedAt)}</span>
                          {att.submittedAt && (
                            <span>Submitted: {formatDateTime(att.submittedAt)}</span>
                          )}
                          {att.gradedAt && <span>Graded: {formatDateTime(att.gradedAt)}</span>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            )}

            {/* TAB 3: COURSES & DETAILED STUDY LOG */}
            {activeTab === "courses" && (
              <div className="space-y-6">
                <Card
                  title="Enrolled Courses"
                  description="Subject-by-subject completion status and remaining lessons."
                >
                  {overview.courses.length === 0 ? (
                    <EmptyState
                      icon={<IconBook size={20} />}
                      title="No enrolled courses"
                      description="Enroll in a learning package to unlock courses for this learner."
                    />
                  ) : (
                    <div className="grid gap-4 md:grid-cols-2">
                      {overview.courses.map((c) => (
                        <div
                          key={c.courseId}
                          className="rounded-xl border border-slate-200/80 bg-white p-4"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <h4 className="text-sm font-bold text-slate-900">{c.courseTitle}</h4>
                              <p className="mt-0.5 text-xs text-slate-500">
                                {c.category ?? "General"} · {c.level}
                              </p>
                            </div>
                            <Badge tone={c.enrolmentStatus === "ACTIVE" ? "success" : "danger"}>
                              {c.enrolmentStatus}
                            </Badge>
                          </div>
                          <div className="mt-3 flex items-center justify-between text-xs font-medium text-slate-700">
                            <span>
                              {c.completedLessons} of {c.totalLessons} lessons completed
                            </span>
                            <span>{c.completionPercent}%</span>
                          </div>
                          <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full bg-indigo-600"
                              style={{ width: `${c.completionPercent}%` }}
                            />
                          </div>
                          <div className="mt-2.5 flex flex-wrap justify-between gap-1 text-[11px] text-slate-500">
                            <span>Last studied: {formatDateTime(c.lastAccessedAt)}</span>
                            <span>Access ends: {formatShortDate(c.expiresAt)}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>

                <Card
                  title="Lesson-by-Lesson Study Log"
                  description="Exact watch duration, completion percentage, and timestamp for recent lessons."
                >
                  {overview.recentActivity.length === 0 ? (
                    <p className="text-sm text-slate-500">No lesson study history recorded yet.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                          <tr>
                            <th className="py-2.5 pr-4">Lesson</th>
                            <th className="py-2.5 pr-4">Course</th>
                            <th className="py-2.5 pr-4">Progress</th>
                            <th className="py-2.5 pr-4">Study Time</th>
                            <th className="py-2.5 pr-4">Status</th>
                            <th className="py-2.5 text-right">Last Accessed</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {overview.recentActivity.map((act) => (
                            <tr key={`${act.lessonId}-${act.lastAccessedAt}`}>
                              <td className="py-3 pr-4 font-medium text-slate-900">
                                {act.lessonTitle}
                              </td>
                              <td className="py-3 pr-4 text-xs text-slate-600">
                                {act.courseTitle}
                              </td>
                              <td className="py-3 pr-4 text-xs font-semibold text-slate-700">
                                {act.completionPercent}%
                              </td>
                              <td className="py-3 pr-4 text-xs text-slate-600">
                                {act.watchedMinutes} min
                              </td>
                              <td className="py-3 pr-4">
                                <Badge tone={act.status === "COMPLETED" ? "success" : "brand"}>
                                  {act.status}
                                </Badge>
                              </td>
                              <td className="py-3 text-right text-xs text-slate-500">
                                {formatDateTime(act.lastAccessedAt)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Card>
              </div>
            )}

            {/* TAB 4: CERTIFICATES, PACKAGES & BILLING */}
            {activeTab === "credentials" && (
              <div className="space-y-6">
                <Card
                  title="Earned Certificates"
                  description="Verifiable course completion certificates earned by this learner."
                >
                  {overview.certificates.length === 0 ? (
                    <EmptyState
                      icon={<IconAward size={20} />}
                      title="No certificates earned yet"
                      description="Certificates appear here once your child completes all lessons and passes required assessments in a course."
                    />
                  ) : (
                    <div className="grid gap-4 md:grid-cols-2">
                      {overview.certificates.map((cert) => (
                        <div
                          key={cert.id}
                          className="flex flex-col justify-between rounded-xl border border-slate-200/80 bg-white p-4"
                        >
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <h4 className="text-sm font-bold text-slate-900">
                                {cert.courseTitle}
                              </h4>
                              <Badge tone={cert.status === "ISSUED" ? "success" : "danger"}>
                                {cert.status}
                              </Badge>
                            </div>
                            <p className="mt-1 font-mono text-xs text-slate-600">
                              {cert.certificateCode}
                            </p>
                            <p className="mt-1 text-xs text-slate-500">
                              Issued {formatShortDate(cert.issuedAt)}
                              {cert.revokedReason ? ` · Revoked: ${cert.revokedReason}` : ""}
                            </p>
                          </div>
                          <div className="mt-3 pt-2 border-t border-slate-100">
                            <Link
                              href={`/verify/${encodeURIComponent(cert.certificateCode)}`}
                              className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
                            >
                              Verify Official Certificate →
                            </Link>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>

                <div className="grid gap-6 lg:grid-cols-2">
                  <Card
                    title="Package Entitlements"
                    description="Active and past learning access windows."
                  >
                    {overview.entitlements.length === 0 ? (
                      <p className="text-sm text-slate-500">No package entitlements recorded.</p>
                    ) : (
                      <div className="space-y-2.5">
                        {overview.entitlements.map((ent) => {
                          const daysLeft = Math.ceil(
                            (new Date(ent.expiresAt).getTime() - Date.now()) /
                              (1000 * 60 * 60 * 24),
                          );
                          const expiringSoon = ent.status === "ACTIVE" && daysLeft > 0 && daysLeft <= 7;
                          return (
                            <div
                              key={ent.id}
                              className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 p-3.5"
                            >
                              <div>
                                <div className="text-sm font-semibold text-slate-900">
                                  {ent.packageName}
                                </div>
                                <div className="mt-0.5 text-xs text-slate-500">
                                  {formatShortDate(ent.startsAt)} → {formatShortDate(ent.expiresAt)}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5">
                                {expiringSoon && (
                                  <Badge tone="warning">{daysLeft}d left</Badge>
                                )}
                                <Badge tone={ent.status === "ACTIVE" ? "success" : "danger"}>
                                  {ent.status}
                                </Badge>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </Card>

                  <Card
                    title="Payment History"
                    description="Tuition & package payments recorded for this learner."
                  >
                    {overview.payments.length === 0 ? (
                      <p className="text-sm text-slate-500">No payments recorded yet.</p>
                    ) : (
                      <div className="space-y-2.5">
                        {overview.payments.map((pay) => (
                          <div
                            key={pay.id}
                            className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 p-3.5"
                          >
                            <div>
                              <div className="text-sm font-semibold text-slate-900">
                                {pay.packageName} · {formatNaira(pay.amountKobo)}
                              </div>
                              <div className="mt-0.5 text-xs text-slate-500">
                                {pay.method.replaceAll("_", " ")} ·{" "}
                                {formatShortDate(pay.approvedAt ?? pay.createdAt)}
                              </div>
                            </div>
                            <Badge
                              tone={
                                pay.status === "SUCCEEDED"
                                  ? "success"
                                  : pay.status === "REFUNDED" ||
                                      pay.status === "CHARGEBACK" ||
                                      pay.status === "FAILED"
                                    ? "danger"
                                    : "warning"
                              }
                            >
                              {pay.status}
                            </Badge>
                          </div>
                        ))}
                      </div>
                    )}
                  </Card>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </TenantShell>
  );
}
