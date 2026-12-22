"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ApiClientError } from "@edu/api-client";
import type { AuthenticatedUserView } from "@edu/types";
import { Alert, Badge, Button, Card, Input } from "@edu/ui";
import { createApiClient } from "@/lib/api";

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export default function AccountSecurityPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthenticatedUserView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // MFA enrollment state
  const [mfaSetup, setMfaSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [totpCode, setTotpCode] = useState("");

  // Password change state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");

  // Create workspace state
  const [tenantName, setTenantName] = useState("");
  const [tenantSlug, setTenantSlug] = useState("");

  const loadMe = useCallback(async () => {
    try {
      const res = await createApiClient().me();
      setUser(res.user);
    } catch {
      router.push("/login?next=/security");
    }
  }, [router]);

  useEffect(() => {
    void loadMe();
  }, [loadMe]);

  async function handleStartMfa() {
    setError(null);
    setNotice(null);
    try {
      const setup = await createApiClient().setupMfa();
      setMfaSetup(setup);
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "MFA setup failed");
    }
  }

  async function handleVerifyMfa(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await createApiClient().verifyMfa({ code: totpCode.trim() });
      setMfaSetup(null);
      setTotpCode("");
      setNotice("Two-factor authentication (TOTP MFA) is now enabled on your account.");
      await loadMe();
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Invalid MFA code");
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await createApiClient().changePassword({ currentPassword, newPassword });
      setCurrentPassword("");
      setNewPassword("");
      setNotice("Password updated successfully.");
    } catch (err) {
      setError(
        err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Failed to change password",
      );
    }
  }

  async function handleCreateTenant(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const slug = tenantSlug.trim() || slugify(tenantName);
      const created = await createApiClient().createTenant({
        name: tenantName.trim(),
        slug,
        currency: "NGN",
        timezone: "Africa/Lagos",
        planCode: "starter",
      });
      router.push(`/t/${created.slug}/dashboard`);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Failed to create workspace",
      );
    }
  }

  async function handleSignOut() {
    try {
      await createApiClient().logout();
    } finally {
      router.push("/login");
    }
  }

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-6 py-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Account &amp; Security</h1>
          <p className="text-sm text-slate-600">
            {user ? `${user.fullName} · ${user.email}` : "Loading account..."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {user && user.platformRoles.length > 0 && (
            <Link
              href="/platform"
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Platform Console
            </Link>
          )}
          <Button type="button" variant="secondary" onClick={() => void handleSignOut()}>
            Sign Out
          </Button>
        </div>
      </div>

      {error && <Alert tone="danger">{error}</Alert>}
      {notice && <Alert tone="success">{notice}</Alert>}

      <Card
        title="Your Institution Workspaces"
        description="Switch between academies you belong to or launch a new workspace."
      >
        <div className="space-y-4">
          {user && user.memberships.length > 0 ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {user.memberships.map((m) => (
                <Link
                  key={m.tenantId}
                  href={`/t/${m.tenantSlug}/dashboard`}
                  className="rounded-xl border border-slate-200 bg-white p-4 transition hover:border-slate-400"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{m.tenantName}</span>
                    <Badge tone={m.tenantStatus === "ACTIVE" ? "success" : "warning"}>
                      {m.tenantStatus}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    <code>/t/{m.tenantSlug}</code> · {m.roles.join(", ")}
                  </p>
                </Link>
              ))}
            </div>
          ) : (
            <p className="text-sm text-slate-500">
              You do not belong to any institution workspace yet.
            </p>
          )}

          <form
            onSubmit={handleCreateTenant}
            className="grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-3"
          >
            <Input
              required
              minLength={3}
              value={tenantName}
              onChange={(e) => {
                setTenantName(e.target.value);
                if (!tenantSlug) setTenantSlug(slugify(e.target.value));
              }}
              placeholder="New Academy Name"
            />
            <Input
              required
              minLength={3}
              value={tenantSlug}
              onChange={(e) => setTenantSlug(slugify(e.target.value))}
              placeholder="academy-slug"
            />
            <Button type="submit">Create Workspace</Button>
          </form>
        </div>
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        <Card
          title="Two-Factor Authentication (TOTP MFA)"
          description="Recommended for Institution Owners, Finance Officers, and Platform Admins."
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-sm text-slate-700">Status</span>
              <Badge tone={user?.mfaEnabled ? "success" : "warning"}>
                {user?.mfaEnabled ? "ENABLED" : "NOT CONFIGURED"}
              </Badge>
            </div>

            {!mfaSetup ? (
              <Button type="button" variant="secondary" onClick={() => void handleStartMfa()}>
                {user?.mfaEnabled ? "Reconfigure Authenticator App" : "Set Up Authenticator App"}
              </Button>
            ) : (
              <form onSubmit={handleVerifyMfa} className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs text-slate-600">
                  Add this secret key to Google Authenticator, 1Password, or Authy, then enter the
                  6-digit code to activate MFA:
                </p>
                <div className="rounded bg-white p-2 font-mono text-xs break-all text-slate-900">
                  {mfaSetup.secret}
                </div>
                <div className="text-[11px] break-all text-slate-500">{mfaSetup.otpauthUri}</div>
                <Input
                  required
                  maxLength={6}
                  inputMode="numeric"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  placeholder="Enter 6-digit code"
                />
                <Button type="submit" className="w-full">
                  Verify &amp; Enable MFA
                </Button>
              </form>
            )}
          </div>
        </Card>

        <Card title="Change Password" description="Update your account password.">
          <form onSubmit={handleChangePassword} className="space-y-3">
            <Input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Current password"
            />
            <Input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password (min 8 characters)"
            />
            <Button type="submit" className="w-full">
              Update Password
            </Button>
          </form>
        </Card>
      </div>
    </main>
  );
}
