"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ApiClientError } from "@edu/api-client";
import type { CourseView, TenantOverviewView } from "@edu/types";
import { Alert, Badge, Card, StatCard } from "@edu/ui";
import { createApiClient } from "@/lib/api";
import { TenantShell } from "@/components/TenantShell";

export default function TenantDashboardPage() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;

  const [overview, setOverview] = useState<TenantOverviewView | null>(null);
  const [courses, setCourses] = useState<CourseView[]>([]);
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
        if (err instanceof ApiClientError) {
          setError(`${err.code}: ${err.message}`);
        } else {
          setError("Could not connect to API server. Start @edu/server to load live tenant data.");
        }
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [slug]);

  return (
    <TenantShell slug={slug} tenant={overview?.tenant ?? null}>
      {error ? (
        <Alert tone="danger">{error}</Alert>
      ) : (
        <div className="space-y-8">
          {overview && (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                label="Members"
                value={overview.memberCount}
                hint={`${overview.activeMemberCount} active · ${overview.suspendedMemberCount} suspended`}
              />
              <StatCard
                label="Pending Invites"
                value={overview.pendingInvitationCount}
                hint="Awaiting acceptance"
              />
              <StatCard
                label="Courses"
                value={overview.courseCount}
                hint="Tenant course catalog"
              />
              <StatCard
                label="Audit Events (7d)"
                value={overview.recentAuditCount}
                hint={`${overview.guardianLinkCount} active guardian links`}
              />
            </div>
          )}

          <div className="grid gap-6 md:grid-cols-2">
            <Card title="Courses" description="Scoped to your tenant and role permissions.">
              {courses.length === 0 ? (
                <p className="text-sm text-slate-500">No courses visible yet.</p>
              ) : (
                <ul className="space-y-2">
                  {courses.map((c) => (
                    <li key={c.id}>
                      <Link
                        href={`/t/${slug}/courses/${c.id}`}
                        className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-sm hover:border-slate-300 hover:bg-slate-50"
                      >
                        <div>
                          <span className="font-medium text-slate-800">{c.title}</span>
                          <span className="ml-2 text-xs text-slate-400">
                            {c.moduleCount} mod · {c.lessonCount} lessons
                          </span>
                        </div>
                        <Badge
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

            <Card title="Quick Actions" description="Learning, Guardian &amp; Admin Portals">
              <div className="grid gap-2.5 sm:grid-cols-2">
                <Link
                  href={`/t/${slug}/learn`}
                  className="rounded-lg border border-slate-200 px-4 py-3 text-sm font-medium text-slate-800 hover:bg-slate-50"
                >
                  My Learning Dashboard
                </Link>
                <Link
                  href={`/t/${slug}/assessments`}
                  className="rounded-lg border border-slate-200 px-4 py-3 text-sm font-medium text-slate-800 hover:bg-slate-50"
                >
                  Assessments &amp; Grading
                </Link>
                <Link
                  href={`/t/${slug}/certificates`}
                  className="rounded-lg border border-slate-200 px-4 py-3 text-sm font-medium text-slate-800 hover:bg-slate-50"
                >
                  Certificates &amp; Verification
                </Link>
                <Link
                  href={`/t/${slug}/admin/analytics`}
                  className="rounded-lg border border-slate-200 px-4 py-3 text-sm font-medium text-slate-800 hover:bg-slate-50"
                >
                  Revenue &amp; Learning Analytics
                </Link>
                <Link
                  href={`/t/${slug}/guardian`}
                  className="rounded-lg border border-slate-200 px-4 py-3 text-sm font-medium text-slate-800 hover:bg-slate-50"
                >
                  Parent / Guardian Portal
                </Link>
                <Link
                  href={`/t/${slug}/courses`}
                  className="rounded-lg border border-slate-200 px-4 py-3 text-sm font-medium text-slate-800 hover:bg-slate-50"
                >
                  Courses &amp; Curriculum Studio
                </Link>
                <Link
                  href={`/t/${slug}/packages`}
                  className="rounded-lg border border-slate-200 px-4 py-3 text-sm font-medium text-slate-800 hover:bg-slate-50"
                >
                  Learning Packages &amp; Checkout
                </Link>
                <Link
                  href={`/t/${slug}/admin/finance`}
                  className="rounded-lg border border-slate-200 px-4 py-3 text-sm font-medium text-slate-800 hover:bg-slate-50"
                >
                  Finance, Approvals &amp; Refunds
                </Link>
                <Link
                  href={`/t/${slug}/admin/users`}
                  className="rounded-lg border border-slate-200 px-4 py-3 text-sm font-medium text-slate-800 hover:bg-slate-50"
                >
                  Manage Users &amp; Invites
                </Link>
                <Link
                  href={`/t/${slug}/admin/guardians`}
                  className="rounded-lg border border-slate-200 px-4 py-3 text-sm font-medium text-slate-800 hover:bg-slate-50"
                >
                  Guardian Oversight Links
                </Link>
                <Link
                  href={`/t/${slug}/admin/settings`}
                  className="rounded-lg border border-slate-200 px-4 py-3 text-sm font-medium text-slate-800 hover:bg-slate-50"
                >
                  Settings &amp; Branding
                </Link>
                <Link
                  href={`/t/${slug}/admin/audit`}
                  className="rounded-lg border border-slate-200 px-4 py-3 text-sm font-medium text-slate-800 hover:bg-slate-50"
                >
                  Inspect Audit Trail
                </Link>
              </div>
            </Card>
          </div>
        </div>
      )}
    </TenantShell>
  );
}
