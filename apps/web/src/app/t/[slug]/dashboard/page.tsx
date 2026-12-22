"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ApiClientError } from "@edu/api-client";
import type { CourseView, TenantOverviewView } from "@edu/types";
import { Alert, Badge, Card, EmptyState, StatCard } from "@edu/ui";
import { createApiClient } from "@/lib/api";
import { TenantShell } from "@/components/TenantShell";
import {
  IconArrowRight,
  IconAudit,
  IconAward,
  IconBook,
  IconChart,
  IconClipboard,
  IconGraduation,
  IconHeart,
  IconLock,
  IconPackage,
  IconSettings,
  IconUsers,
  IconWallet,
} from "@/components/Icons";

export default function TenantDashboardPage() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;

  const [overview, setOverview] = useState<TenantOverviewView | null>(null);
  const [courses, setCourses] = useState<CourseView[]>([]);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const client = createApiClient(slug);

    async function load() {
      try {
        const data = await client.getCurrentTenantOverview(slug);
        if (!active) return;
        setOverview(data);

        try {
          const courseList = await client.listCourses(slug);
          if (active) setCourses(courseList);
        } catch {
          // User role might not have course-listing permission in this view
        }
      } catch (err) {
        if (!active) return;
        if (err instanceof ApiClientError && (err.status === 401 || err.status === 403)) {
          setAuthError(true);
          setError(err.message);
        } else if (err instanceof ApiClientError) {
          setError(`${err.code}: ${err.message}`);
        } else {
          setError("Could not connect to API server.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [slug]);

  const quickPortals = [
    {
      href: `/t/${slug}/learn`,
      title: "My Learning",
      desc: "Watch lessons & track progress",
      icon: <IconGraduation size={17} />,
      tone: "bg-indigo-50 text-indigo-600",
    },
    {
      href: `/t/${slug}/assessments`,
      title: "Assessments",
      desc: "Quizzes, exams & grading queue",
      icon: <IconClipboard size={17} />,
      tone: "bg-violet-50 text-violet-600",
    },
    {
      href: `/t/${slug}/certificates`,
      title: "Certificates",
      desc: "Claim & verify credentials",
      icon: <IconAward size={17} />,
      tone: "bg-emerald-50 text-emerald-600",
    },
    {
      href: `/t/${slug}/courses`,
      title: "Courses Studio",
      desc: "Curriculum, videos & staff",
      icon: <IconBook size={17} />,
      tone: "bg-sky-50 text-sky-600",
    },
    {
      href: `/t/${slug}/packages`,
      title: "Packages & Checkout",
      desc: "NGN bundles & Paystack",
      icon: <IconPackage size={17} />,
      tone: "bg-amber-50 text-amber-600",
    },
    {
      href: `/t/${slug}/admin/finance`,
      title: "Finance Ledger",
      desc: "Offline approvals & refunds",
      icon: <IconWallet size={17} />,
      tone: "bg-emerald-50 text-emerald-600",
    },
    {
      href: `/t/${slug}/admin/analytics`,
      title: "Analytics",
      desc: "Revenue, engagement & pass rates",
      icon: <IconChart size={17} />,
      tone: "bg-indigo-50 text-indigo-600",
    },
    {
      href: `/t/${slug}/guardian`,
      title: "Guardian Portal",
      desc: "Monitor linked wards",
      icon: <IconHeart size={17} />,
      tone: "bg-rose-50 text-rose-600",
    },
    {
      href: `/t/${slug}/admin/users`,
      title: "Users & Invites",
      desc: "Roles, staff & suspensions",
      icon: <IconUsers size={17} />,
      tone: "bg-slate-100 text-slate-700",
    },
    {
      href: `/t/${slug}/admin/settings`,
      title: "Settings & Branding",
      desc: "Paystack subaccount & theme",
      icon: <IconSettings size={17} />,
      tone: "bg-slate-100 text-slate-700",
    },
  ];

  return (
    <TenantShell slug={slug} tenant={overview?.tenant ?? null}>
      {authError ? (
        <div className="mx-auto max-w-lg rounded-2xl border border-slate-200/80 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 ring-1 ring-indigo-100">
            <IconLock size={22} />
          </div>
          <h2 className="mt-4 text-lg font-bold text-slate-900">Sign in to access {slug}</h2>
          <p className="mt-2 text-sm text-slate-500">
            {error ?? "You need an active membership in this workspace to view its dashboard."}
          </p>
          <div className="mt-6 flex justify-center gap-3">
            <Link
              href={`/login?next=${encodeURIComponent(`/t/${slug}/dashboard`)}`}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
            >
              Sign in to Workspace
              <IconArrowRight size={15} />
            </Link>
          </div>
        </div>
      ) : loading ? (
        <div className="space-y-6">
          <div className="h-32 animate-pulse rounded-2xl bg-slate-200/70" />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-28 animate-pulse rounded-2xl bg-white" />
            ))}
          </div>
        </div>
      ) : error ? (
        <Alert tone="danger">{error}</Alert>
      ) : (
        <div className="space-y-7">
          {/* Branded Welcome Banner */}
          {overview && (
            <div
              className="relative overflow-hidden rounded-2xl p-6 text-white shadow-md sm:p-7"
              style={{
                background: `linear-gradient(135deg, ${overview.tenant.branding.primaryColor || "#0f172a"} 0%, ${overview.tenant.branding.accentColor || "#4f46e5"} 100%)`,
              }}
            >
              <div className="pointer-events-none absolute -top-16 -right-16 h-56 w-56 rounded-full bg-white/10 blur-2xl" />
              <div className="relative flex flex-wrap items-center justify-between gap-4">
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold text-white backdrop-blur-xs">
                    Institution Command Center · {overview.tenant.currency}
                  </span>
                  <h2 className="mt-2.5 text-2xl font-extrabold tracking-tight">
                    {overview.tenant.name}
                  </h2>
                  <p className="mt-1 text-sm text-white/80">
                    {overview.tenant.branding.tagline ??
                      "Manage courses, enrolments, assessments, certificates, and NGN revenue."}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2.5">
                  <Link
                    href={`/t/${slug}/courses`}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-xs font-bold text-slate-900 shadow-xs transition hover:bg-slate-100"
                  >
                    Open Courses Studio
                    <IconArrowRight size={14} />
                  </Link>
                  <Link
                    href={`/t/${slug}/admin/analytics`}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-4 py-2 text-xs font-semibold text-white backdrop-blur-xs transition hover:bg-white/20"
                  >
                    View Analytics
                  </Link>
                </div>
              </div>
            </div>
          )}

          {/* KPI Strip */}
          {overview && (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                label="Total Members"
                value={overview.memberCount}
                hint={`${overview.activeMemberCount} active · ${overview.suspendedMemberCount} suspended`}
                icon={<IconUsers size={20} />}
                accent="indigo"
              />
              <StatCard
                label="Pending Invites"
                value={overview.pendingInvitationCount}
                hint="Awaiting acceptance"
                icon={<IconHeart size={20} />}
                accent="amber"
              />
              <StatCard
                label="Courses"
                value={overview.courseCount}
                hint="Institution catalog"
                icon={<IconBook size={20} />}
                accent="emerald"
              />
              <StatCard
                label="Audit Events (7d)"
                value={overview.recentAuditCount}
                hint={`${overview.guardianLinkCount} active guardian links`}
                icon={<IconAudit size={20} />}
                accent="slate"
              />
            </div>
          )}

          {/* Courses + Quick Launch */}
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <Card
                title="Active Courses"
                description="Scoped to your institution and role permissions."
                action={
                  <Link
                    href={`/t/${slug}/courses`}
                    className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
                  >
                    Manage all →
                  </Link>
                }
              >
                {courses.length === 0 ? (
                  <EmptyState
                    icon={<IconBook size={18} />}
                    title="No courses visible yet"
                    description="Create a course in the studio or check My Learning if you are enrolled as a student."
                  />
                ) : (
                  <ul className="space-y-2.5">
                    {courses.map((c) => (
                      <li key={c.id}>
                        <Link
                          href={`/t/${slug}/courses/${c.id}`}
                          className="group flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/40 px-4 py-3 transition hover:border-indigo-200 hover:bg-indigo-50/30"
                        >
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold text-slate-900 group-hover:text-indigo-700">
                              {c.title}
                            </div>
                            <div className="mt-0.5 text-xs text-slate-500">
                              {c.moduleCount} module{c.moduleCount === 1 ? "" : "s"} ·{" "}
                              {c.lessonCount} lesson{c.lessonCount === 1 ? "" : "s"}
                              {c.category ? ` · ${c.category}` : ""}
                            </div>
                          </div>
                          <Badge
                            dot
                            tone={
                              c.status === "PUBLISHED"
                                ? "success"
                                : c.status === "SCHEDULED"
                                  ? "brand"
                                  : c.status === "DRAFT"
                                    ? "warning"
                                    : "neutral"
                            }
                          >
                            {c.status}
                          </Badge>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>

            <div className="lg:col-span-7">
              <Card
                title="Workspace Modules"
                description="Jump directly into learning, grading, billing, and governance portals."
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  {quickPortals.map((item) => (
                    <Link
                      key={item.href}
                      href={item.href}
                      className="group flex items-center gap-3.5 rounded-xl border border-slate-200/80 bg-white p-3.5 transition hover:border-indigo-200 hover:bg-indigo-50/20 hover:shadow-xs"
                    >
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${item.tone}`}
                      >
                        {item.icon}
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 group-hover:text-indigo-700">
                          {item.title}
                        </div>
                        <div className="truncate text-xs text-slate-500">{item.desc}</div>
                      </div>
                    </Link>
                  ))}
                </div>
              </Card>
            </div>
          </div>
        </div>
      )}
    </TenantShell>
  );
}
