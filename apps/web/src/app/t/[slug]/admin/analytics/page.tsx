"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { ApiClientError } from "@edu/api-client";
import type { TenantAnalyticsOverviewView, TenantView } from "@edu/types";
import { Alert, Badge, Card, EmptyState, StatCard } from "@edu/ui";
import { createApiClient } from "@/lib/api";
import { TenantShell } from "@/components/TenantShell";

function formatNgn(kobo: number): string {
  return `₦${(kobo / 100).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function TenantAnalyticsPage() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;

  const [tenant, setTenant] = useState<TenantView | null>(null);
  const [analytics, setAnalytics] = useState<TenantAnalyticsOverviewView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const client = createApiClient(slug);
    Promise.all([client.getCurrentTenant(slug), client.getTenantAnalytics(slug)])
      .then(([t, data]) => {
        if (!active) return;
        setTenant(t);
        setAnalytics(data);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof ApiClientError
            ? `${err.code}: ${err.message}`
            : "Admin or finance permissions required to view analytics.",
        );
      });
    return () => {
      active = false;
    };
  }, [slug]);

  return (
    <TenantShell slug={slug} tenant={tenant}>
      <div className="space-y-6">
        {error && <Alert tone="danger">{error}</Alert>}

        {analytics && (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                label="Gross Revenue (NGN)"
                value={formatNgn(analytics.revenue.grossRevenueKobo)}
                hint={`${analytics.revenue.succeededPaymentCount} settled · ${analytics.revenue.pendingOfflineCount} pending`}
              />
              <StatCard
                label="Institution Net"
                value={formatNgn(analytics.revenue.institutionNetKobo)}
                hint={`Platform fees: ${formatNgn(analytics.revenue.platformFeesKobo)}`}
              />
              <StatCard
                label="Active Learners"
                value={analytics.engagement.activeLearners}
                hint={`${analytics.engagement.lessonsCompleted} lessons · ${analytics.engagement.totalWatchMinutes} study mins`}
              />
              <StatCard
                label="Assessment Pass Rate"
                value={`${analytics.assessments.passRatePercent}%`}
                hint={`${analytics.assessments.gradedAttempts} graded · ${analytics.assessments.pendingGradingCount} pending`}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <StatCard
                label="Certificates Issued"
                value={analytics.engagement.certificatesIssued}
                hint={`${analytics.engagement.certificatesRevoked} revoked`}
              />
              <StatCard
                label="Refunds & Chargebacks"
                value={analytics.revenue.refundedCount + analytics.revenue.chargebackCount}
                hint={`${analytics.revenue.refundedCount} refunds · ${analytics.revenue.chargebackCount} chargebacks`}
              />
              <StatCard
                label="Active Entitlements"
                value={analytics.engagement.activeEntitlements}
                hint={`${analytics.engagement.totalEnrolments} total course enrolments`}
              />
            </div>

            <Card title="Per-Course Performance" description="Enrolment, completion, assessments, and issued certificates by course.">
              {analytics.courses.length === 0 ? (
                <EmptyState title="No courses yet" />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                      <tr>
                        <th className="py-2 pr-4">Course</th>
                        <th className="py-2 pr-4">Status</th>
                        <th className="py-2 pr-4">Active Enrolments</th>
                        <th className="py-2 pr-4">Avg Completion</th>
                        <th className="py-2 pr-4">Assessments</th>
                        <th className="py-2">Certificates</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {analytics.courses.map((c) => (
                        <tr key={c.courseId}>
                          <td className="py-3 pr-4 font-medium text-slate-900">{c.title}</td>
                          <td className="py-3 pr-4">
                            <Badge tone={c.status === "PUBLISHED" ? "success" : "warning"}>
                              {c.status}
                            </Badge>
                          </td>
                          <td className="py-3 pr-4">{c.enrolledCount}</td>
                          <td className="py-3 pr-4">{c.avgCompletionPercent}%</td>
                          <td className="py-3 pr-4">{c.assessmentCount}</td>
                          <td className="py-3">{c.certificatesIssued}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </>
        )}
      </div>
    </TenantShell>
  );
}
