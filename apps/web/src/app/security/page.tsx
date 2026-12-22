"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ApiClientError } from "@edu/api-client";
import type { AuthenticatedUserView } from "@edu/types";
import { Alert, Badge, Button, Card, EmptyState, Input } from "@edu/ui";
import { createApiClient } from "@/lib/api";
import {
  BrandLogo,
  IconArrowRight,
  IconBuilding,
  IconLock,
  IconLogout,
  IconShieldCheck,
} from "@/components/Icons";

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

  const [mfaSetup, setMfaSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [totpCode, setTotpCode] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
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
    <div className="min-h-screen bg-[#f8fafc]">
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-4 px-6">
          <Link href="/">
            <BrandLogo />
          </Link>
          <div className="flex items-center gap-2">
            {user && user.platformRoles.length > 0 && (
              <Link
                href="/platform"
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Platform Console
              </Link>
            )}
            <Button type="button" variant="secondary" size="sm" onClick={() => void handleSignOut()}>
              <IconLogout size={14} />
              Sign Out
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-6 py-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600 text-sm font-extrabold text-white shadow-sm">
              {(user?.fullName ?? "SG").slice(0, 2).toUpperCase()}
            </div>
            <div>
              <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
                {user?.fullName ?? "Account & Security"}
              </h1>
              <p className="font-mono text-xs text-slate-500">
                {user ? user.email : "Loading profile..."}
              </p>
            </div>
          </div>
          {user && (
            <Badge dot tone={user.mfaEnabled ? "success" : "warning"}>
              {user.mfaEnabled ? "MFA PROTECTED" : "MFA NOT ENABLED"}
            </Badge>
          )}
        </div>

        {error && <Alert tone="danger">{error}</Alert>}
        {notice && <Alert tone="success">{notice}</Alert>}

        <Card
          title="Institution Workspaces"
          description="Switch between academies you belong to or provision a new isolated workspace."
        >
          <div className="space-y-5">
            {user && user.memberships.length > 0 ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {user.memberships.map((m) => (
                  <Link
                    key={m.tenantId}
                    href={`/t/${m.tenantSlug}/dashboard`}
                    className="group flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/40 p-4 transition hover:border-indigo-200 hover:bg-indigo-50/30"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-xs font-extrabold text-indigo-700 ring-1 ring-indigo-100">
                        {m.tenantName.slice(0, 2).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold text-slate-900 group-hover:text-indigo-700">
                          {m.tenantName}
                        </div>
                        <div className="mt-0.5 truncate text-xs text-slate-500">
                          <span className="font-mono">/t/{m.tenantSlug}</span> ·{" "}
                          {m.roles.join(", ")}
                        </div>
                      </div>
                    </div>
                    <Badge dot tone={m.tenantStatus === "ACTIVE" ? "success" : "warning"}>
                      {m.tenantStatus}
                    </Badge>
                  </Link>
                ))}
              </div>
            ) : (
              <EmptyState
                icon={<IconBuilding size={18} />}
                title="No institution workspaces yet"
                description="Create your first tutorial academy below or accept an invite link."
              />
            )}

            <form
              onSubmit={handleCreateTenant}
              className="grid gap-3 border-t border-slate-100 pt-5 sm:grid-cols-12"
            >
              <div className="sm:col-span-5">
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
              </div>
              <div className="sm:col-span-4">
                <Input
                  required
                  minLength={3}
                  value={tenantSlug}
                  onChange={(e) => setTenantSlug(slugify(e.target.value))}
                  placeholder="academy-slug"
                  className="font-mono text-xs"
                />
              </div>
              <div className="sm:col-span-3">
                <Button type="submit" className="w-full">
                  Launch
                  <IconArrowRight size={14} />
                </Button>
              </div>
            </form>
          </div>
        </Card>

        <div className="grid gap-6 md:grid-cols-2">
          <Card
            title="Two-Factor Authentication (TOTP)"
            description="Recommended for Institution Owners, Finance Officers, and Platform Admins."
            action={<IconShieldCheck size={18} className="text-indigo-600" />}
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 px-4 py-3">
                <span className="text-xs font-semibold text-slate-600">Current status</span>
                <Badge dot tone={user?.mfaEnabled ? "success" : "warning"}>
                  {user?.mfaEnabled ? "ENABLED" : "NOT CONFIGURED"}
                </Badge>
              </div>

              {!mfaSetup ? (
                <Button type="button" variant="secondary" onClick={() => void handleStartMfa()}>
                  {user?.mfaEnabled ? "Reconfigure Authenticator App" : "Set Up Authenticator App"}
                </Button>
              ) : (
                <form
                  onSubmit={handleVerifyMfa}
                  className="space-y-3 rounded-xl border border-indigo-100 bg-indigo-50/40 p-4"
                >
                  <p className="text-xs text-slate-600">
                    Add this secret key to Google Authenticator, Authy, or 1Password, then enter
                    the 6-digit verification code:
                  </p>
                  <div className="rounded-lg border border-slate-200 bg-white p-2.5 font-mono text-xs break-all text-slate-900">
                    {mfaSetup.secret}
                  </div>
                  <div className="font-mono text-[10px] break-all text-slate-500">
                    {mfaSetup.otpauthUri}
                  </div>
                  <Input
                    required
                    maxLength={6}
                    inputMode="numeric"
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                    placeholder="Enter 6-digit code"
                    className="font-mono tracking-widest"
                  />
                  <Button type="submit" className="w-full">
                    Verify &amp; Enable MFA
                  </Button>
                </form>
              )}
            </div>
          </Card>

          <Card
            title="Change Password"
            description="Keep your global account credentials up to date."
            action={<IconLock size={18} className="text-slate-400" />}
          >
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
    </div>
  );
}
