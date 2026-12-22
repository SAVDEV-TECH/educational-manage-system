"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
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
import { GoogleSignIn } from "@/components/GoogleSignIn";
import {
  BrandLogo,
  IconAudit,
  IconBook,
  IconBuilding,
  IconLock,
  IconLogout,
  IconSearch,
  IconShield,
  IconShieldCheck,
  IconUsers,
} from "@/components/Icons";

export default function PlatformAdminPage() {
  const router = useRouter();
  const [overview, setOverview] = useState<PlatformOverviewView | null>(null);
  const [tenants, setTenants] = useState<PlatformTenantSummaryView[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogView[]>([]);
  const [statusFilter, setStatusFilter] = useState<TenantStatus | "">("");
  const [search, setSearch] = useState("");
  const [reason, setReason] = useState("Administrative compliance update");
  const [loading, setLoading] = useState(true);
  const [authBlocked, setAuthBlocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadPlatform = useCallback(async () => {
    const client = createApiClient();
    setError(null);
    setAuthBlocked(false);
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
      if (err instanceof ApiClientError && (err.status === 401 || err.status === 403)) {
        setAuthBlocked(true);
        setError(err.message);
      } else {
        setError(
          err instanceof ApiClientError
            ? `${err.code}: ${err.message}`
            : "Unable to load platform operations data.",
        );
      }
    } finally {
      setLoading(false);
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
      setNotice(`Institution status updated to ${nextStatus}.`);
      await loadPlatform();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Status update failed",
      );
    }
  }

  async function handleSignOut() {
    try {
      await createApiClient().logout();
    } finally {
      router.push("/login?next=/platform");
    }
  }

  return (
    <div className="min-h-screen bg-[#f8fafc]">
      {/* Dark Executive Platform Header */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0b1120] text-white">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-6">
          <div className="flex items-center gap-4">
            <Link href="/">
              <BrandLogo dark />
            </Link>
            <span className="hidden h-5 w-px bg-white/15 sm:block" />
            <div className="hidden items-center gap-2 sm:flex">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/30 bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-300">
                <IconShieldCheck size={13} />
                Platform Operations
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/t/acme-academy/dashboard"
              className="hidden rounded-xl border border-white/15 bg-white/[0.06] px-3.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.12] sm:inline-flex"
            >
              Demo Tenant
            </Link>
            <Link
              href="/security"
              className="rounded-xl border border-white/15 bg-white/[0.06] px-3.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.12]"
            >
              Account &amp; MFA
            </Link>
            {authBlocked ? (
              <Link
                href="/login?next=/platform"
                className="rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-500"
              >
                Sign in
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3 py-1.5 text-xs font-semibold text-slate-300 transition hover:bg-rose-500/20 hover:text-rose-200"
              >
                <IconLogout size={14} />
                <span className="hidden sm:inline">Sign out</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-8 px-6 py-8">
        {/* Page Heading */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
              Platform Super-Admin Console
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Global tenant governance, soft-freeze protections, subscription oversight, and
              cross-tenant audit stream.
            </p>
          </div>
          {overview && (
            <div className="inline-flex items-center gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/70 px-3.5 py-2 text-xs font-semibold text-emerald-800">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              All platform systems operational
            </div>
          )}
        </div>

        {notice && <Alert tone="success">{notice}</Alert>}

        {/* Clean Access Gate when not signed in as Platform Admin */}
        {authBlocked ? (
          <div className="mx-auto max-w-lg rounded-2xl border border-slate-200/80 bg-white p-8 text-center shadow-[0_4px_24px_rgba(15,23,42,0.05)]">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 ring-1 ring-indigo-100">
              <IconLock size={22} />
            </div>
            <h2 className="mt-4 text-lg font-bold text-slate-900">
              Platform Operator Sign-In Required
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-500">
              {error ??
                "This console is restricted to authenticated Platform Super-Admins and Support Agents."}
            </p>
            <div className="mt-5">
              <GoogleSignIn mode="signin" enableOneTap nextPath="/platform" />
            </div>
            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-left text-xs text-slate-600">
              <div className="font-semibold text-slate-800">Demo Super-Admin Credentials</div>
              <div className="mt-1 font-mono text-[11px]">
                Email: <span className="text-slate-900">superadmin@platform.local</span>
                <br />
                Password: <span className="text-slate-900">Password123!</span>
              </div>
            </div>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link
                href="/login?next=/platform"
                className="inline-flex items-center justify-center rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700"
              >
                Sign in to Platform Console
              </Link>
              <Link
                href="/"
                className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                Back to Home
              </Link>
            </div>
          </div>
        ) : loading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-28 animate-pulse rounded-2xl border border-slate-200/80 bg-white p-5"
              />
            ))}
          </div>
        ) : (
          <>
            {error && <Alert tone="danger">{error}</Alert>}

            {overview && (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <StatCard
                  label="Institutions"
                  value={overview.totalTenants}
                  hint={`${overview.activeTenants} active · ${overview.softFrozenTenants} soft-frozen`}
                  icon={<IconBuilding size={20} />}
                  accent="indigo"
                />
                <StatCard
                  label="Suspended"
                  value={overview.suspendedTenants}
                  hint="Blocked from all access"
                  icon={<IconShield size={20} />}
                  accent={overview.suspendedTenants > 0 ? "rose" : "emerald"}
                />
                <StatCard
                  label="Global Users"
                  value={overview.totalUsers}
                  hint="Verified global accounts"
                  icon={<IconUsers size={20} />}
                  accent="emerald"
                />
                <StatCard
                  label="Courses & Events (7d)"
                  value={`${overview.totalCourses} / ${overview.recentAuditCount}`}
                  hint="Catalog size · recent audit trail"
                  icon={<IconBook size={20} />}
                  accent="amber"
                />
              </div>
            )}

            {/* Institutions Table */}
            <Card
              title="Institution Registry"
              description="Inspect tenant workspaces and enforce ACTIVE, SOFT_FROZEN, or SUSPENDED lifecycle controls."
              action={
                <Badge tone="brand">
                  {tenants.length} workspace{tenants.length === 1 ? "" : "s"}
                </Badge>
              }
            >
              <div className="mb-5 grid gap-3 lg:grid-cols-12">
                <div className="relative lg:col-span-5">
                  <IconSearch
                    size={15}
                    className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-slate-400"
                  />
                  <Input
                    placeholder="Search institution name or slug..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="pl-9"
                  />
                </div>
                <div className="lg:col-span-3">
                  <Select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as TenantStatus | "")}
                  >
                    <option value="">All lifecycle statuses</option>
                    {TENANT_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="lg:col-span-4">
                  <Input
                    placeholder="Audit reason for status change..."
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </div>
              </div>

              {tenants.length === 0 ? (
                <EmptyState
                  icon={<IconBuilding size={20} />}
                  title="No institutions match your filters"
                  description="Clear the search term or lifecycle status filter to view all registered workspaces."
                />
              ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-200/80">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200/80 bg-slate-50/80 uppercase">
                      <tr>
                        <th className="px-4 py-3">Institution</th>
                        <th className="px-4 py-3">Subscription Plan</th>
                        <th className="px-4 py-3">Workspace Activity</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3 text-right">Governance Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {tenants.map((t) => (
                        <tr key={t.id}>
                          <td className="px-4 py-3.5">
                            <div className="flex items-center gap-3">
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-xs font-extrabold text-indigo-700 ring-1 ring-indigo-100">
                                {t.name.slice(0, 2).toUpperCase()}
                              </div>
                              <div>
                                <Link
                                  href={`/t/${t.slug}/dashboard`}
                                  className="font-semibold text-slate-900 hover:text-indigo-600"
                                >
                                  {t.name}
                                </Link>
                                <div className="font-mono text-[11px] text-slate-500">
                                  /t/{t.slug}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="font-medium capitalize text-slate-800">
                              {t.planCode ?? "starter"}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {t.subscriptionStatus ?? "TRIAL"}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 text-xs text-slate-600 tabular-nums">
                            <span className="font-semibold text-slate-900">{t.memberCount}</span>{" "}
                            members ·{" "}
                            <span className="font-semibold text-slate-900">{t.courseCount}</span>{" "}
                            courses ·{" "}
                            <span className="font-semibold text-slate-900">
                              {t.pendingInvitationCount}
                            </span>{" "}
                            invites
                          </td>
                          <td className="px-4 py-3.5">
                            <Badge
                              dot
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
                          <td className="px-4 py-3.5 text-right">
                            <div className="inline-flex flex-wrap justify-end gap-1.5">
                              {t.status !== "ACTIVE" && (
                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="sm"
                                  onClick={() => void handleStatusChange(t.id, "ACTIVE")}
                                >
                                  Activate
                                </Button>
                              )}
                              {t.status !== "SOFT_FROZEN" && (
                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="sm"
                                  onClick={() => void handleStatusChange(t.id, "SOFT_FROZEN")}
                                >
                                  Soft Freeze
                                </Button>
                              )}
                              {t.status !== "SUSPENDED" && (
                                <Button
                                  type="button"
                                  variant="danger"
                                  size="sm"
                                  onClick={() => void handleStatusChange(t.id, "SUSPENDED")}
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

            {/* Recent Global Audit Stream */}
            <Card
              title="Global Security & Audit Stream"
              description="Latest 15 immutable cross-tenant security, billing, and lifecycle events."
              action={<IconAudit size={16} className="text-slate-400" />}
            >
              {auditLogs.length === 0 ? (
                <EmptyState
                  icon={<IconAudit size={20} />}
                  title="No platform audit events recorded yet"
                />
              ) : (
                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/80">
                  {auditLogs.map((a) => (
                    <div
                      key={a.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs transition hover:bg-slate-50/80"
                    >
                      <div className="flex flex-wrap items-center gap-2.5">
                        <Badge tone={a.action.includes("security") ? "danger" : "brand"}>
                          {a.action}
                        </Badge>
                        <span className="font-mono text-[11px] text-slate-500">
                          {a.resourceType}
                          {a.resourceId ? `:${a.resourceId.slice(0, 8)}` : ""}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-slate-400">
                        {new Date(a.createdAt).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </>
        )}
      </main>
    </div>
  );
}
