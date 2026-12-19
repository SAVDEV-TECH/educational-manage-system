"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { ApiClientError } from "@edu/api-client";
import type { GuardianLinkView, TenantMemberView, TenantView } from "@edu/types";
import { Alert, Badge, Button, Card, EmptyState, Select } from "@edu/ui";
import { createApiClient } from "@/lib/api";
import { TenantShell } from "@/components/TenantShell";

export default function TenantGuardiansPage() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;

  const [tenant, setTenant] = useState<TenantView | null>(null);
  const [members, setMembers] = useState<TenantMemberView[]>([]);
  const [links, setLinks] = useState<GuardianLinkView[]>([]);
  const [guardianUserId, setGuardianUserId] = useState("");
  const [childUserId, setChildUserId] = useState("");
  const [relationship, setRelationship] = useState<"PARENT" | "GUARDIAN">("PARENT");
  const [consentGranted, setConsentGranted] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const client = createApiClient(slug);
    try {
      const [t, userList, linkList] = await Promise.all([
        client.getCurrentTenant(slug),
        client.listUsers(slug),
        client.listGuardianLinks(slug),
      ]);
      setTenant(t);
      setMembers(userList);
      setLinks(linkList);
      if (!guardianUserId && userList[0]) setGuardianUserId(userList[0].userId);
      if (!childUserId && userList[1]) setChildUserId(userList[1].userId);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Failed to load guardian links",
      );
    }
  }, [slug, guardianUserId, childUserId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleCreateLink(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await createApiClient(slug).createGuardianLink(
        {
          guardianUserId,
          childUserId,
          relationship,
          consentGranted,
        },
        slug,
      );
      setNotice("Guardian link created and consent recorded.");
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Failed to create link");
    }
  }

  async function handleRevoke(linkId: string) {
    setError(null);
    setNotice(null);
    try {
      await createApiClient(slug).revokeGuardianLink(linkId, slug);
      setNotice("Guardian link revoked.");
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Failed to revoke link");
    }
  }

  return (
    <TenantShell slug={slug} tenant={tenant}>
      <div className="space-y-6">
        {error && <Alert tone="danger">{error}</Alert>}
        {notice && <Alert tone="success">{notice}</Alert>}

        <Card title="Link Guardian to Learner" description="Records verifiable oversight consent in compliance logs.">
          <form onSubmit={handleCreateLink} className="grid gap-3 md:grid-cols-4">
            <Select value={guardianUserId} onChange={(e) => setGuardianUserId(e.target.value)} required>
              <option value="">Select guardian...</option>
              {members.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.fullName} ({m.email})
                </option>
              ))}
            </Select>

            <Select value={childUserId} onChange={(e) => setChildUserId(e.target.value)} required>
              <option value="">Select learner...</option>
              {members.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.fullName} ({m.email})
                </option>
              ))}
            </Select>

            <Select
              value={relationship}
              onChange={(e) => setRelationship(e.target.value as "PARENT" | "GUARDIAN")}
            >
              <option value="PARENT">PARENT</option>
              <option value="GUARDIAN">GUARDIAN</option>
            </Select>

            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={consentGranted}
                  onChange={(e) => setConsentGranted(e.target.checked)}
                />
                Consent verified
              </label>
              <Button type="submit">Create Link</Button>
            </div>
          </form>
        </Card>

        <Card title="Guardian Links" description="Parent/guardian oversight relationships within this institution.">
          {links.length === 0 ? (
            <EmptyState title="No guardian links yet" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-4">Guardian</th>
                    <th className="py-2 pr-4">Learner</th>
                    <th className="py-2 pr-4">Relationship</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {links.map((l) => (
                    <tr key={l.id}>
                      <td className="py-3 pr-4">
                        <div className="font-medium text-slate-900">{l.guardianFullName}</div>
                        <div className="text-xs text-slate-500">{l.guardianEmail}</div>
                      </td>
                      <td className="py-3 pr-4">
                        <div className="font-medium text-slate-900">{l.childFullName}</div>
                        <div className="text-xs text-slate-500">{l.childEmail}</div>
                      </td>
                      <td className="py-3 pr-4">
                        <Badge tone="brand">{l.relationship}</Badge>
                      </td>
                      <td className="py-3 pr-4">
                        <Badge tone={l.status === "ACTIVE" ? "success" : "danger"}>{l.status}</Badge>
                      </td>
                      <td className="py-3 text-right">
                        {l.status === "ACTIVE" && (
                          <Button
                            type="button"
                            variant="danger"
                            onClick={() => void handleRevoke(l.id)}
                            className="px-3 py-1 text-xs"
                          >
                            Revoke
                          </Button>
                        )}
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
