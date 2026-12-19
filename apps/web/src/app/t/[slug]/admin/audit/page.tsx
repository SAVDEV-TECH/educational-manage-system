"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { ApiClientError } from "@edu/api-client";
import type { AuditLogView, PaginationMeta, TenantView } from "@edu/types";
import { Alert, Badge, Button, Card, EmptyState, Input } from "@edu/ui";
import { createApiClient } from "@/lib/api";
import { TenantShell } from "@/components/TenantShell";

export default function TenantAuditPage() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;

  const [tenant, setTenant] = useState<TenantView | null>(null);
  const [logs, setLogs] = useState<AuditLogView[]>([]);
  const [meta, setMeta] = useState<PaginationMeta>({
    page: 1,
    pageSize: 20,
    totalItems: 0,
    totalPages: 1,
  });
  const [actionFilter, setActionFilter] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    const client = createApiClient(slug);
    try {
      const [t, res] = await Promise.all([
        client.getCurrentTenant(slug),
        client.listAuditLogs(
          {
            page,
            pageSize: 20,
            ...(actionFilter.trim() ? { action: actionFilter.trim() } : {}),
            ...(search.trim() ? { search: search.trim() } : {}),
          },
          slug,
        ),
      ]);
      setTenant(t);
      setLogs(res.items);
      setMeta(res.meta);
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Failed to load audit logs");
    }
  }, [slug, page, actionFilter, search]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  return (
    <TenantShell slug={slug} tenant={tenant}>
      <div className="space-y-6">
        {error && <Alert tone="danger">{error}</Alert>}

        <Card title="Audit Trail" description="Immutable security and administrative event log for this tenant.">
          <div className="mb-4 grid gap-3 sm:grid-cols-3">
            <Input
              placeholder="Filter by action (e.g. users.)"
              value={actionFilter}
              onChange={(e) => {
                setPage(1);
                setActionFilter(e.target.value);
              }}
            />
            <Input
              placeholder="Search metadata or resource..."
              value={search}
              onChange={(e) => {
                setPage(1);
                setSearch(e.target.value);
              }}
            />
            <Button type="button" variant="secondary" onClick={() => void loadLogs()}>
              Refresh
            </Button>
          </div>

          {logs.length === 0 ? (
            <EmptyState title="No matching audit events" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-4">Timestamp</th>
                    <th className="py-2 pr-4">Action</th>
                    <th className="py-2 pr-4">Resource</th>
                    <th className="py-2">Metadata</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {logs.map((entry) => (
                    <tr key={entry.id}>
                      <td className="py-2.5 pr-4 text-xs whitespace-nowrap text-slate-500">
                        {new Date(entry.createdAt).toLocaleString()}
                      </td>
                      <td className="py-2.5 pr-4">
                        <Badge tone="brand">{entry.action}</Badge>
                      </td>
                      <td className="py-2.5 pr-4 text-xs text-slate-700">
                        {entry.resourceType}
                        {entry.resourceId ? `:${entry.resourceId.slice(0, 8)}` : ""}
                      </td>
                      <td className="py-2.5 font-mono text-xs text-slate-600">
                        {JSON.stringify(entry.metadata)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="mt-4 flex items-center justify-between text-xs text-slate-500">
            <span>
              Page {meta.page} of {meta.totalPages} ({meta.totalItems} events)
            </span>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1 text-xs"
              >
                Previous
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={page >= meta.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="px-3 py-1 text-xs"
              >
                Next
              </Button>
            </div>
          </div>
        </Card>
      </div>
    </TenantShell>
  );
}
