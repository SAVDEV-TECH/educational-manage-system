"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { ApiClientError } from "@edu/api-client";
import {
  TENANT_ROLES,
  type InvitationView,
  type TenantMemberView,
  type TenantRole,
  type TenantView,
} from "@edu/types";
import { Alert, Badge, Button, Card, EmptyState, Input, Select } from "@edu/ui";
import { createApiClient } from "@/lib/api";
import { TenantShell } from "@/components/TenantShell";

export default function TenantUsersPage() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;

  const [tenant, setTenant] = useState<TenantView | null>(null);
  const [members, setMembers] = useState<TenantMemberView[]>([]);
  const [invitations, setInvitations] = useState<InvitationView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Invite form
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [inviteRole, setInviteRole] = useState<TenantRole>("TEACHER");
  const [lastToken, setLastToken] = useState<string | null>(null);

  // Inline role editing
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [draftRoles, setDraftRoles] = useState<TenantRole[]>([]);

  const loadAll = useCallback(async () => {
    const client = createApiClient(slug);
    try {
      const [t, userList] = await Promise.all([
        client.getCurrentTenant(slug),
        client.listUsers(slug),
      ]);
      setTenant(t);
      setMembers(userList);

      try {
        const invList = await client.listInvitations(slug);
        setInvitations(invList);
      } catch {
        // User may have USERS_READ without USERS_INVITE
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Failed to load users");
    }
  }, [slug]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLastToken(null);
    try {
      const client = createApiClient(slug);
      const res = await client.inviteUser(
        {
          email: inviteEmail,
          ...(inviteName.trim() ? { fullName: inviteName.trim() } : {}),
          roles: [inviteRole],
        },
        slug,
      );
      setLastToken(res.token);
      setNotice(`Invitation sent to ${inviteEmail}.`);
      setInviteEmail("");
      setInviteName("");
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Failed to invite user");
    }
  }

  async function handleRevokeInvitation(invitationId: string) {
    setError(null);
    setNotice(null);
    try {
      await createApiClient(slug).revokeInvitation(invitationId, slug);
      setNotice("Invitation revoked.");
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Failed to revoke invitation");
    }
  }

  async function handleToggleStatus(member: TenantMemberView) {
    setError(null);
    setNotice(null);
    const nextStatus = member.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
    try {
      await createApiClient(slug).updateMemberStatus(member.userId, { status: nextStatus }, slug);
      setNotice(`${member.fullName} is now ${nextStatus}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Failed to update status");
    }
  }

  async function handleSaveRoles(userId: string) {
    if (draftRoles.length === 0) {
      setError("Select at least one role.");
      return;
    }
    setError(null);
    setNotice(null);
    try {
      await createApiClient(slug).updateMemberRoles(userId, { roles: draftRoles }, slug);
      setEditingUserId(null);
      setNotice("Member roles updated.");
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Failed to update roles");
    }
  }

  return (
    <TenantShell slug={slug} tenant={tenant}>
      <div className="space-y-6">
        {error && <Alert tone="danger">{error}</Alert>}
        {notice && <Alert tone="success">{notice}</Alert>}
        {lastToken && (
          <Alert tone="info">
            Invitation token (share with invitee in dev/test):{" "}
            <code className="font-mono font-semibold">{lastToken}</code>
          </Alert>
        )}

        <Card title="Invite Staff or Learner" description="Issue a role-scoped invitation to join this workspace.">
          <form onSubmit={handleInvite} className="grid gap-3 md:grid-cols-4">
            <Input
              type="email"
              required
              placeholder="user@school.ng"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
            />
            <Input
              placeholder="Full name (optional)"
              value={inviteName}
              onChange={(e) => setInviteName(e.target.value)}
            />
            <Select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as TenantRole)}
            >
              {TENANT_ROLES.map((role) => (
                <option key={role} value={role}>
                  {role}
                </option>
              ))}
            </Select>
            <Button type="submit">Send Invitation</Button>
          </form>
        </Card>

        <Card title="Workspace Members" description={`${members.length} member(s) in ${slug}`}>
          {members.length === 0 ? (
            <EmptyState title="No members found" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-4">Member</th>
                    <th className="py-2 pr-4">Roles</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {members.map((m) => (
                    <tr key={m.userId}>
                      <td className="py-3 pr-4">
                        <div className="font-medium text-slate-900">{m.fullName}</div>
                        <div className="text-xs text-slate-500">{m.email}</div>
                      </td>
                      <td className="py-3 pr-4">
                        {editingUserId === m.userId ? (
                          <div className="flex flex-wrap gap-2">
                            {TENANT_ROLES.map((r) => {
                              const checked = draftRoles.includes(r);
                              return (
                                <label key={r} className="flex items-center gap-1 text-xs">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() =>
                                      setDraftRoles((prev) =>
                                        checked ? prev.filter((x) => x !== r) : [...prev, r],
                                      )
                                    }
                                  />
                                  {r}
                                </label>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {m.roles.map((r) => (
                              <Badge key={r} tone="brand">
                                {r}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-3 pr-4">
                        <Badge tone={m.status === "ACTIVE" ? "success" : "danger"}>
                          {m.status}
                        </Badge>
                      </td>
                      <td className="py-3 text-right">
                        <div className="inline-flex gap-2">
                          {editingUserId === m.userId ? (
                            <>
                              <Button
                                type="button"
                                onClick={() => void handleSaveRoles(m.userId)}
                                className="px-3 py-1 text-xs"
                              >
                                Save
                              </Button>
                              <Button
                                type="button"
                                variant="secondary"
                                onClick={() => setEditingUserId(null)}
                                className="px-3 py-1 text-xs"
                              >
                                Cancel
                              </Button>
                            </>
                          ) : (
                            <>
                              <Button
                                type="button"
                                variant="secondary"
                                onClick={() => {
                                  setEditingUserId(m.userId);
                                  setDraftRoles(m.roles);
                                }}
                                className="px-3 py-1 text-xs"
                              >
                                Edit Roles
                              </Button>
                              <Button
                                type="button"
                                variant={m.status === "ACTIVE" ? "danger" : "secondary"}
                                onClick={() => void handleToggleStatus(m)}
                                className="px-3 py-1 text-xs"
                              >
                                {m.status === "ACTIVE" ? "Suspend" : "Activate"}
                              </Button>
                            </>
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

        <Card title="Invitations" description="Pending, accepted, expired, and revoked invitations.">
          {invitations.length === 0 ? (
            <EmptyState title="No invitations issued yet" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-4">Email</th>
                    <th className="py-2 pr-4">Roles</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2 pr-4">Expires</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {invitations.map((inv) => (
                    <tr key={inv.id}>
                      <td className="py-3 pr-4 font-medium text-slate-900">{inv.email}</td>
                      <td className="py-3 pr-4">
                        <div className="flex flex-wrap gap-1">
                          {inv.roleCodes.map((r) => (
                            <Badge key={r}>{r}</Badge>
                          ))}
                        </div>
                      </td>
                      <td className="py-3 pr-4">
                        <Badge
                          tone={
                            inv.status === "ACCEPTED"
                              ? "success"
                              : inv.status === "PENDING"
                                ? "warning"
                                : "danger"
                          }
                        >
                          {inv.status}
                        </Badge>
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-500">
                        {new Date(inv.expiresAt).toLocaleDateString()}
                      </td>
                      <td className="py-3 text-right">
                        {inv.status === "PENDING" && (
                          <Button
                            type="button"
                            variant="danger"
                            onClick={() => void handleRevokeInvitation(inv.id)}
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
