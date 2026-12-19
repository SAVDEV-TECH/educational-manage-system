"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ApiClientError } from "@edu/api-client";
import type { PublicCertificateVerificationView } from "@edu/types";
import { Alert, Badge, Card } from "@edu/ui";
import { createApiClient } from "@/lib/api";

export default function PublicCertificateVerifyPage() {
  const params = useParams<{ code: string }>();
  const code = params.code;

  const [result, setResult] = useState<PublicCertificateVerificationView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    createApiClient()
      .verifyCertificate(code)
      .then((res) => {
        if (active) setResult(res);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof ApiClientError
            ? `${err.code}: ${err.message}`
            : "Certificate could not be verified.",
        );
      });
    return () => {
      active = false;
    };
  }, [code]);

  return (
    <main className="mx-auto flex min-h-screen max-w-xl items-center px-6 py-12">
      <Card
        className="w-full"
        title="Certificate Verification"
        description={`Credential code: ${code}`}
      >
        {error ? (
          <Alert tone="danger">{error}</Alert>
        ) : !result ? (
          <p className="text-sm text-slate-500">Verifying credential...</p>
        ) : (
          <div className="space-y-4">
            <Alert tone={result.valid ? "success" : "danger"}>
              {result.valid
                ? "This certificate is authentic and currently valid."
                : `This certificate was REVOKED${result.revokedReason ? ` (${result.revokedReason})` : ""}.`}
            </Alert>

            <dl className="divide-y divide-slate-100 text-sm">
              <div className="flex justify-between py-2">
                <dt className="text-slate-500">Status</dt>
                <dd>
                  <Badge tone={result.valid ? "success" : "danger"}>{result.status}</Badge>
                </dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-slate-500">Recipient</dt>
                <dd className="font-medium text-slate-900">{result.recipientName}</dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-slate-500">Course</dt>
                <dd className="font-medium text-slate-900">{result.courseTitle}</dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-slate-500">Institution</dt>
                <dd className="font-medium text-slate-900">{result.institutionName}</dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-slate-500">Issued At</dt>
                <dd className="text-slate-700">{new Date(result.issuedAt).toLocaleString()}</dd>
              </div>
              {result.revokedAt && (
                <div className="flex justify-between py-2">
                  <dt className="text-slate-500">Revoked At</dt>
                  <dd className="text-rose-700">{new Date(result.revokedAt).toLocaleString()}</dd>
                </div>
              )}
            </dl>

            <div className="pt-2">
              <Link
                href="/"
                className="text-xs font-medium text-slate-600 hover:text-slate-900 hover:underline"
              >
                ← Back to Educational Platform
              </Link>
            </div>
          </div>
        )}
      </Card>
    </main>
  );
}
