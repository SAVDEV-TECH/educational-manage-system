"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ApiClientError } from "@edu/api-client";
import type { CertificateView, EnrolledCourseCardView, TenantView } from "@edu/types";
import { Alert, Badge, Button, Card, EmptyState } from "@edu/ui";
import { createApiClient } from "@/lib/api";
import { TenantShell } from "@/components/TenantShell";

export default function TenantCertificatesPage() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;

  const [tenant, setTenant] = useState<TenantView | null>(null);
  const [certs, setCerts] = useState<CertificateView[]>([]);
  const [enrolledCourses, setEnrolledCourses] = useState<EnrolledCourseCardView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const client = createApiClient(slug);
    try {
      const [t, dash] = await Promise.all([
        client.getCurrentTenant(slug),
        client.getLearningDashboard(slug),
      ]);
      setTenant(t);
      setEnrolledCourses(dash.enrolledCourses);

      try {
        const tenantCerts = await client.listTenantCertificates(slug);
        setCerts(tenantCerts);
      } catch {
        const myCerts = await client.listMyCertificates(slug);
        setCerts(myCerts);
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Failed to load certificates",
      );
    }
  }, [slug]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleClaim(courseId: string) {
    setError(null);
    setNotice(null);
    try {
      const issued = await createApiClient(slug).claimCourseCertificate(courseId, slug);
      setNotice(`Certificate issued! Code: ${issued.certificateCode}`);
      await loadAll();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Unable to issue certificate",
      );
    }
  }

  return (
    <TenantShell slug={slug} tenant={tenant}>
      <div className="space-y-6">
        {error && <Alert tone="danger">{error}</Alert>}
        {notice && <Alert tone="success">{notice}</Alert>}

        {enrolledCourses.length > 0 && (
          <Card
            title="Claim Course Certificate"
            description="Complete 100% of lessons and pass all published assessments to earn a verifiable certificate."
          >
            <div className="grid gap-3 md:grid-cols-2">
              {enrolledCourses.map((c) => (
                <div
                  key={c.courseId}
                  className="flex items-center justify-between rounded-lg border border-slate-200 px-4 py-3 text-sm"
                >
                  <div>
                    <div className="font-medium text-slate-900">{c.courseTitle}</div>
                    <div className="text-xs text-slate-500">
                      Progress: {c.completionPercent}% ({c.completedLessons}/{c.totalLessons} lessons)
                    </div>
                  </div>
                  <Button
                    type="button"
                    onClick={() => void handleClaim(c.courseId)}
                    className="px-3 py-1.5 text-xs"
                  >
                    Claim Certificate
                  </Button>
                </div>
              ))}
            </div>
          </Card>
        )}

        <Card
          title="Issued & Revoked Certificates"
          description="Publicly verifiable credentials; automatically flagged REVOKED upon refund or chargeback."
        >
          {certs.length === 0 ? (
            <EmptyState title="No certificates issued yet" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-4">Recipient</th>
                    <th className="py-2 pr-4">Course</th>
                    <th className="py-2 pr-4">Verification Code</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2 text-right">Verify</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {certs.map((cert) => (
                    <tr key={cert.id}>
                      <td className="py-3 pr-4">
                        <div className="font-medium text-slate-900">{cert.userFullName}</div>
                        <div className="text-xs text-slate-500">{cert.userEmail}</div>
                      </td>
                      <td className="py-3 pr-4 text-slate-700">{cert.courseTitle}</td>
                      <td className="py-3 pr-4 font-mono text-xs text-slate-700">
                        {cert.certificateCode}
                      </td>
                      <td className="py-3 pr-4">
                        <Badge tone={cert.status === "ISSUED" ? "success" : "danger"}>
                          {cert.status}
                        </Badge>
                      </td>
                      <td className="py-3 text-right">
                        <Link
                          href={`/verify/${cert.certificateCode}`}
                          className="text-xs font-medium text-indigo-600 hover:underline"
                        >
                          Public Verification →
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </TenantShell>
  );
}
