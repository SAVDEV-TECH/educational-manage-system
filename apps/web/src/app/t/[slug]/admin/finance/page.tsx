"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { ApiClientError } from "@edu/api-client";
import {
  PAYMENT_STATUSES,
  type EntitlementView,
  type PaymentStatus,
  type PaymentView,
  type TenantView,
} from "@edu/types";
import { Alert, Badge, Button, Card, EmptyState, Input, Select } from "@edu/ui";
import { createApiClient } from "@/lib/api";
import { TenantShell } from "@/components/TenantShell";

function formatNgn(kobo: number): string {
  return `₦${(kobo / 100).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function paymentTone(status: PaymentStatus) {
  if (status === "SUCCEEDED") return "success" as const;
  if (status === "PENDING" || status === "MAKER_VERIFIED") return "warning" as const;
  return "danger" as const;
}

export default function TenantFinancePage() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;

  const [tenant, setTenant] = useState<TenantView | null>(null);
  const [payments, setPayments] = useState<PaymentView[]>([]);
  const [entitlements, setEntitlements] = useState<EntitlementView[]>([]);
  const [statusFilter, setStatusFilter] = useState<PaymentStatus | "">("");
  const [actionReason, setActionReason] = useState("Verified by finance team");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadFinance = useCallback(async () => {
    const client = createApiClient(slug);
    try {
      const [t, payList, entList] = await Promise.all([
        client.getCurrentTenant(slug),
        client.listPayments(statusFilter ? { status: statusFilter } : {}, slug),
        client.listEntitlements({}, slug),
      ]);
      setTenant(t);
      setPayments(payList);
      setEntitlements(entList);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? `${err.code}: ${err.message}`
          : "Finance officer or owner permissions required.",
      );
    }
  }, [slug, statusFilter]);

  useEffect(() => {
    void loadFinance();
  }, [loadFinance]);

  async function handleApprove(paymentId: string) {
    setError(null);
    setNotice(null);
    try {
      const res = await createApiClient(slug).approveOfflinePayment(paymentId, {}, slug);
      setNotice(
        res.awaitingCheckerApproval
          ? "Step 1 (Maker) verified. A second finance approver must complete final approval."
          : "Payment approved and learner entitlement activated.",
      );
      await loadFinance();
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Approval failed");
    }
  }

  async function handleReject(paymentId: string) {
    setError(null);
    setNotice(null);
    try {
      await createApiClient(slug).rejectOfflinePayment(
        paymentId,
        { reason: actionReason.trim().length >= 3 ? actionReason.trim() : "Invalid receipt" },
        slug,
      );
      setNotice("Offline payment rejected.");
      await loadFinance();
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Reject failed");
    }
  }

  async function handleRefund(paymentId: string) {
    setError(null);
    setNotice(null);
    try {
      const res = await createApiClient(slug).refundPayment(
        paymentId,
        { reason: actionReason.trim().length >= 3 ? actionReason.trim() : "Customer refund" },
        slug,
      );
      setNotice(
        `Payment refunded. Revoked ${res.revokedEnrolmentCount} course enrolment(s)` +
          (res.revokedCertificateCount > 0
            ? ` and ${res.revokedCertificateCount} issued certificate(s).`
            : "."),
      );
      await loadFinance();
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Refund failed");
    }
  }

  async function handleSweep() {
    setError(null);
    setNotice(null);
    try {
      const res = await createApiClient(slug).sweepExpiredEntitlements(slug);
      setNotice(
        `Expiry sweep completed: ${res.expiredEntitlementCount} entitlement(s) and ${res.expiredEnrolmentCount} enrolment(s) marked EXPIRED.`,
      );
      await loadFinance();
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Sweep failed");
    }
  }

  return (
    <TenantShell slug={slug} tenant={tenant}>
      <div className="space-y-6">
        {error && <Alert tone="danger">{error}</Alert>}
        {notice && <Alert tone="success">{notice}</Alert>}

        <Card
          title="Payments Ledger & Offline Approvals"
          description={
            tenant?.requireOfflineMakerChecker
              ? "Maker-checker enabled: two distinct approvers required for offline receipts."
              : "Single-step offline approval enabled. Configure maker-checker in Settings."
          }
        >
          <div className="mb-4 grid gap-3 sm:grid-cols-3">
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as PaymentStatus | "")}
            >
              <option value="">All payment statuses</option>
              {PAYMENT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
            <Input
              placeholder="Reason for reject / refund..."
              value={actionReason}
              onChange={(e) => setActionReason(e.target.value)}
            />
            <Button type="button" variant="secondary" onClick={() => void handleSweep()}>
              Run Entitlement Expiry Sweep
            </Button>
          </div>

          {payments.length === 0 ? (
            <EmptyState title="No payments recorded yet" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-4">Learner / Package</th>
                    <th className="py-2 pr-4">Method &amp; Ref</th>
                    <th className="py-2 pr-4">Amount (NGN)</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {payments.map((p) => (
                    <tr key={p.id}>
                      <td className="py-3 pr-4">
                        <div className="font-medium text-slate-900">{p.studentFullName}</div>
                        <div className="text-xs text-slate-500">
                          {p.studentEmail} · {p.packageName}
                        </div>
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-600">
                        <div>{p.method}</div>
                        <code className="text-slate-500">{p.externalReference ?? p.reference}</code>
                      </td>
                      <td className="py-3 pr-4">
                        <div className="font-medium text-slate-900">{formatNgn(p.amountKobo)}</div>
                        {p.platformFeeKobo > 0 && (
                          <div className="text-xs text-slate-500">
                            Net {formatNgn(p.institutionNetKobo)} (fee {formatNgn(p.platformFeeKobo)})
                          </div>
                        )}
                      </td>
                      <td className="py-3 pr-4">
                        <Badge tone={paymentTone(p.status)}>{p.status}</Badge>
                      </td>
                      <td className="py-3 text-right">
                        <div className="inline-flex gap-1.5">
                          {p.method !== "PAYSTACK" &&
                            (p.status === "PENDING" || p.status === "MAKER_VERIFIED") && (
                              <>
                                <Button
                                  type="button"
                                  onClick={() => void handleApprove(p.id)}
                                  className="px-2.5 py-1 text-xs"
                                >
                                  {p.status === "MAKER_VERIFIED"
                                    ? "Final Approve"
                                    : tenant?.requireOfflineMakerChecker
                                      ? "Verify (Maker)"
                                      : "Approve"}
                                </Button>
                                <Button
                                  type="button"
                                  variant="danger"
                                  onClick={() => void handleReject(p.id)}
                                  className="px-2.5 py-1 text-xs"
                                >
                                  Reject
                                </Button>
                              </>
                            )}
                          {p.status === "SUCCEEDED" && (
                            <Button
                              type="button"
                              variant="danger"
                              onClick={() => void handleRefund(p.id)}
                              className="px-2.5 py-1 text-xs"
                            >
                              Refund &amp; Revoke
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="Learner Entitlements" description="Authoritative access records across this institution.">
          {entitlements.length === 0 ? (
            <EmptyState title="No active or historical entitlements" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-4">Learner</th>
                    <th className="py-2 pr-4">Package</th>
                    <th className="py-2 pr-4">Window</th>
                    <th className="py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {entitlements.map((e) => (
                    <tr key={e.id}>
                      <td className="py-2.5 pr-4">
                        <div className="font-medium text-slate-900">{e.userFullName}</div>
                        <div className="text-xs text-slate-500">{e.userEmail}</div>
                      </td>
                      <td className="py-2.5 pr-4 text-slate-700">{e.packageName}</td>
                      <td className="py-2.5 pr-4 text-xs text-slate-500">
                        {new Date(e.startsAt).toLocaleDateString()} →{" "}
                        {new Date(e.expiresAt).toLocaleDateString()}
                      </td>
                      <td className="py-2.5">
                        <Badge
                          tone={
                            e.status === "ACTIVE"
                              ? "success"
                              : e.status === "EXPIRED"
                                ? "warning"
                                : "danger"
                          }
                        >
                          {e.status}
                        </Badge>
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
