"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ApiClientError } from "@edu/api-client";
import type { PublicCertificateVerificationView } from "@edu/types";
import { Alert, Badge, Button } from "@edu/ui";
import { createApiClient } from "@/lib/api";
import { BrandLogo, IconAward, IconCheck, IconShield } from "@/components/Icons";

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
    <div className="min-h-screen bg-[#f8fafc] bg-dot-grid px-6 py-10">
      <div className="mx-auto max-w-2xl">
        <div className="mb-8 flex items-center justify-between">
          <Link href="/">
            <BrandLogo />
          </Link>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-slate-600 shadow-2xs">
            <IconShield size={14} className="text-indigo-600" /> Public Credential Registry
          </span>
        </div>

        <div className="overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-[0_12px_40px_rgba(15,23,42,0.06)]">
          {/* Status Banner */}
          <div
            className={`px-8 py-6 text-white ${
              error || (result && !result.valid)
                ? "bg-gradient-to-r from-rose-700 to-rose-600"
                : result?.valid
                  ? "bg-gradient-to-r from-emerald-700 to-teal-600"
                  : "bg-[#0b1120]"
            }`}
          >
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15 backdrop-blur-xs">
                  {result?.valid ? <IconCheck size={24} /> : <IconAward size={24} />}
                </div>
                <div>
                  <div className="text-xs font-semibold uppercase tracking-widest text-white/80">
                    Official Credential Verification
                  </div>
                  <h1 className="mt-0.5 text-xl font-extrabold tracking-tight">
                    {error
                      ? "Credential Not Found"
                      : !result
                        ? "Verifying Authenticity..."
                        : result.valid
                          ? "Verified Authentic Certificate"
                          : "Certificate Revoked"}
                  </h1>
                </div>
              </div>
              {result && (
                <Badge tone={result.valid ? "success" : "danger"} dot>
                  {result.status}
                </Badge>
              )}
            </div>
          </div>

          {/* Body */}
          <div className="p-8">
            <div className="mb-6 flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Verification Code
              </span>
              <code className="font-mono text-sm font-bold text-slate-900">{code}</code>
            </div>

            {error ? (
              <Alert tone="danger">{error}</Alert>
            ) : !result ? (
              <div className="space-y-3 py-6">
                <div className="h-5 w-2/3 animate-pulse rounded bg-slate-200" />
                <div className="h-5 w-1/2 animate-pulse rounded bg-slate-100" />
                <div className="h-5 w-3/4 animate-pulse rounded bg-slate-100" />
              </div>
            ) : (
              <div className="space-y-6">
                {!result.valid && (
                  <Alert tone="danger">
                    This credential is no longer valid and was revoked
                    {result.revokedReason ? ` (${result.revokedReason})` : ""}.
                  </Alert>
                )}

                <div className="rounded-2xl border border-slate-200/80 bg-slate-50/40 p-6 text-center">
                  <p className="text-xs font-semibold uppercase tracking-widest text-slate-400">
                    Awarded To
                  </p>
                  <p className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900">
                    {result.recipientName}
                  </p>
                  <p className="mt-2 text-sm text-slate-600">
                    for successfully completing{" "}
                    <span className="font-bold text-slate-900">{result.courseTitle}</span>
                  </p>
                  <p className="mt-1 text-xs font-semibold text-indigo-600">
                    Issued by {result.institutionName}
                  </p>
                </div>

                <dl className="divide-y divide-slate-100 text-sm">
                  <div className="flex items-center justify-between py-3">
                    <dt className="text-slate-500">Issuing Institution</dt>
                    <dd className="font-semibold text-slate-900">{result.institutionName}</dd>
                  </div>
                  <div className="flex items-center justify-between py-3">
                    <dt className="text-slate-500">Course Completed</dt>
                    <dd className="font-semibold text-slate-900">{result.courseTitle}</dd>
                  </div>
                  <div className="flex items-center justify-between py-3">
                    <dt className="text-slate-500">Issued Date</dt>
                    <dd className="font-mono text-xs text-slate-700">
                      {new Date(result.issuedAt).toLocaleString()}
                    </dd>
                  </div>
                  {result.revokedAt && (
                    <div className="flex items-center justify-between py-3">
                      <dt className="text-slate-500">Revoked Date</dt>
                      <dd className="font-mono text-xs text-rose-700">
                        {new Date(result.revokedAt).toLocaleString()}
                      </dd>
                    </div>
                  )}
                </dl>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-5">
                  <Link
                    href="/"
                    className="text-xs font-semibold text-slate-500 transition hover:text-slate-900"
                  >
                    ← Back to ScholarGrid
                  </Link>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => window.print()}
                  >
                    Print Verification Record
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
