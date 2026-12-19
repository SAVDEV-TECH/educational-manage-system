"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ApiClientError } from "@edu/api-client";
import {
  TENANT_STATUSES,
  type AuditLogView,
  type PlatformOverviewView,
  type PlatformTenantSummaryView,
  type TenantStatus,
} from "@edu/types";
import { Alert, Badge, Button, Card, EmptyState, Input, Select, StatCard } from "@edu/ui";
import { createApiClient } from "@/lib/api";

export default function PlatformAdminPage() {
  const [overview, setOverview] = useState<PlatformOverviewView | null>(null);
  const [tenants, setTenants] = useState<PlatformTenantSummaryView[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogView[]>([]);
  const [statusFilter, setStatusFilter] = useState<TenantStatus | "">("");
  const [search, setSearch] = useState("");
  const [reason, setReason] = useState("Administrative compliance update");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadPlatform = useCallback(async () => {
    const client = createApiClient();
    setError(null);
    try {
      const [ov, tRes, aRes] = await Promise.all([
        client.getPlatformOverview(),
        client.listPlatformTenants({
          ...(statusFilter ? { status: statusFilter } : {}),
          ...(search.trim() ? { search: search.trim() } : {}),
          page: 1,
          pageSize: 25,
        }),
        client.listPlatformAuditLogs({ page: 1, pageSize: 15 }),
      ]);
      setOverview(ov);
      setTenants(tRes.items);
      setAuditLogs(aRes.items);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? `${err.code}: ${err.message}`
          : "Sign in as a Platform Super Admin or Support Agent to access this console.",
      );
    }
  }, [statusFilter, search]);

  useEffect(() => {
    void loadPlatform();
  }, [loadPlatform]);

  async function handleStatusChange(tenantId: string, nextStatus: TenantStatus) {
    setError(null);
    setNotice(null);
    try {
      await createApiClient().updateTenantStatus(tenantId, {
        status: nextStatus,
        reason: reason.trim().length >= 3 ? reason.trim() : "Platform status update",
      });
      setNotice(`Tenant status updated to ${nextStatus}.`);
      await loadPlatform();
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Status update failed");
    }
  }

  return (
    <main className="mx-auto max-w-6xl space-y-8 px-6 py-10">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-6">
        <div>
          <Badge tone="brand">Platform Operations</Badge>
          <h1 className="mt-2 text-2xl font-bold text-slate-900">Super-Admin Console</h1>
          <p className="text-sm text-slate-500">
            Cross-tenant lifecycle management, soft-freeze controls, and global audit trail.
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            href="/"
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Home
          </Link>
          <Link
            href="/login"
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            Sign in
          </Link>
        </div>
      </div>

      {error && <Alert tone="danger">{error}</Alert>}
      {notice && <Alert tone="success">{notice}</Alert>}

      {overview && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Tenants"
            value={overview.totalTenants}
            hint={`${overview.activeTenants} active · ${overview.softFrozenTenants} frozen`}
          />
          <StatCard label="Suspended" value={overview.suspendedTenants} hint="Blocked workspaces" />
          <StatCard label="Global Users" value={overview.totalUsers} hint="Registered identities" />
          <StatCard
            label="Courses / Audit (7d)"
            value={`${overview.totalCourses} / ${overview.recentAuditCount}`}
            hint="Platform-wide activity"
          />
        </div>
      )}

      <Card title="Institutions" description="Filter tenants and manage lifecycle status.">
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <Input
            placeholder="Search tenant name or slug..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as TenantStatus | "")}
          >
            <option value="">All statuses</option>
            {TENANT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
          <Input
            placeholder="Reason for status change..."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>

        {tenants.length === 0 ? (
          <EmptyState title="No tenants match the current filter" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="py-2 pr-4">Institution</th>
                  <th className="py-2 pr-4">Plan</th>
                  <th className="py-2 pr-4">Metrics</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 text-right">Lifecycle</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tenants.map((t) => (
                  <tr key={t.id}>
                    <td className="py-3 pr-4">
                      <Link
                        href={`/t/${t.slug}/dashboard`}
                        className="font-medium text-slate-900 hover:underline"
                      >
                        {t.name}
                      </Link>
                      <div className="text-xs text-slate-500">{t.slug}</div>
                    </td>
                    <td className="py-3 pr-4 text-xs text-slate-600">
                      {t.planCode ?? "starter"} ({t.subscriptionStatus ?? "TRIAL"})
                    </td>
                    <td className="py-3 pr-4 text-xs text-slate-600">
                      {t.memberCount} members · {t.courseCount} courses · {t.pendingInvitationCount} invites
                    </td>
                    <td className="py-3 pr-4">
                      <Badge
                        tone={
                          t.status === "ACTIVE"
                            ? "success"
                            : t.status === "SOFT_FROZEN"
                              ? "warning"
                              : "danger"
                        }
                      >
                        {t.status}
                      </Badge>
                    </td>
                    <td className="py-3 text-right">
                      <div className="inline-flex gap-1.5">
                        {t.status !== "ACTIVE" && (
                          <Button
                            type="button"
                            variant="secondary"
                            onClick={() => void handleStatusChange(t.id, "ACTIVE")}
                            className="px-2.5 py-1 text-xs"
                          >
                            Activate
                          </Button>
                        )}
                        {t.status !== "SOFT_FROZEN" && (
                          <Button
                            type="button"
                            variant="secondary"
                            onClick={() => void handleStatusChange(t.id, "SOFT_FROZEN")}
                            className="px-2.5 py-1 text-xs"
                          >
                            Soft Freeze
                          </Button>
                        )}
                        {t.status !== "SUSPENDED" && (
                          <Button
                            type="button"
                            variant="danger"
                            onClick={() => void handleStatusChange(t.id, "SUSPENDED")}
                            className="px-2.5 py-1 text-xs"
                          >
                            Suspend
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

      <Card title="Recent Platform Audit Logs" description="Latest 15 cross-tenant security and admin events.">
        {auditLogs.length === 0 ? (
          <EmptyState title="No platform audit events" />
        ) : (
          <div className="space-y-2">
            {auditLogs.map((a) => (
              <div
                key={a.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2">
                  <Badge tone="brand">{a.action}</Badge>
                  <span className="text-slate-600">{a.resourceType}</span>
                </div>
                <span className="text-slate-400">{new Date(a.createdAt).toLocaleString()}</span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </main>
  );
}
