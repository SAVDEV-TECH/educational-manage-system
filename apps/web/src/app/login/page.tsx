"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ApiClientError } from "@edu/api-client";
import { Alert, Button, Input } from "@edu/ui";
import { createApiClient } from "@/lib/api";
import { AuthShell } from "@/components/AuthShell";
import { GoogleSignIn } from "@/components/GoogleSignIn";
import { IconArrowRight } from "@/components/Icons";

const DEMO_ACCOUNTS = [
  { label: "Academy Owner", email: "owner@acme.local", role: "Acme Academy" },
  { label: "Student", email: "student@acme.local", role: "Acme Academy" },
  { label: "Teacher", email: "teacher@acme.local", role: "Acme Academy" },
  { label: "Finance Officer", email: "finance@acme.local", role: "Acme Academy" },
  { label: "Parent / Guardian", email: "parent@acme.local", role: "Acme Academy" },
  { label: "Platform Super-Admin", email: "superadmin@platform.local", role: "Global Ops" },
];

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [needsMfa, setNeedsMfa] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submitCredentials(targetEmail: string, targetPassword: string) {
    setError(null);
    setLoading(true);
    try {
      const client = createApiClient();
      const result = await client.login({
        email: targetEmail,
        password: targetPassword,
        ...(totpCode ? { totpCode } : {}),
      });

      if (nextPath && nextPath.startsWith("/") && !nextPath.startsWith("//")) {
        router.push(nextPath);
        return;
      }

      const firstTenant = result.user.memberships[0];
      if (firstTenant) {
        router.push(`/t/${firstTenant.tenantSlug}/dashboard`);
      } else if (result.user.platformRoles.length > 0) {
        router.push("/platform");
      } else {
        router.push("/security");
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === "MFA_REQUIRED") {
          setNeedsMfa(true);
        }
        setError(err.message);
      } else {
        setError("Unable to reach authentication server");
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await submitCredentials(email, password);
  }

  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in with Google or your global account credentials to access your institution workspace."
    >
      <GoogleSignIn mode="signin" enableOneTap nextPath={nextPath} />

      <div className="my-5 flex items-center gap-3">
        <div className="h-px flex-1 bg-slate-200" />
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          or continue with email
        </span>
        <div className="h-px flex-1 bg-slate-200" />
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <Alert tone="danger">{error}</Alert>}

        <div>
          <label className="mb-1.5 block text-xs font-semibold text-slate-700" htmlFor="email">
            Email address
          </label>
          <Input
            id="email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="owner@acme.local"
          />
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className="block text-xs font-semibold text-slate-700" htmlFor="password">
              Password
            </label>
            <Link
              href="/forgot-password"
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 hover:underline"
            >
              Forgot password?
            </Link>
          </div>
          <Input
            id="password"
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
          />
        </div>

        {needsMfa && (
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700" htmlFor="totp">
              6-digit Authenticator Code (MFA)
            </label>
            <Input
              id="totp"
              type="text"
              inputMode="numeric"
              maxLength={6}
              required
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value)}
              className="font-mono tracking-widest"
              placeholder="123456"
            />
          </div>
        )}

        <Button type="submit" size="lg" className="w-full" disabled={loading}>
          {loading ? "Signing in..." : "Sign in"}
          {!loading && <IconArrowRight size={15} />}
        </Button>

        <p className="pt-1 text-center text-xs text-slate-500">
          New to ScholarGrid?{" "}
          <Link href="/register" className="font-semibold text-indigo-600 hover:underline">
            Create an account or launch an academy
          </Link>
        </p>
      </form>

      {/* Quick Demo Sign-In Helper */}
      <div className="mt-6 border-t border-slate-100 pt-5">
        <div className="mb-2.5 flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Quick Demo Access
          </span>
          <span className="font-mono text-[10px] text-slate-400">Password123!</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {DEMO_ACCOUNTS.map((acct) => (
            <button
              key={acct.email}
              type="button"
              disabled={loading}
              onClick={() => {
                setEmail(acct.email);
                setPassword("Password123!");
                void submitCredentials(acct.email, "Password123!");
              }}
              className="cursor-pointer rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-left transition hover:border-indigo-200 hover:bg-indigo-50/50 disabled:opacity-50"
            >
              <div className="text-xs font-semibold text-slate-800">{acct.label}</div>
              <div className="truncate font-mono text-[10px] text-slate-500">{acct.role}</div>
            </button>
          ))}
        </div>
      </div>
    </AuthShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<main className="p-8 text-center text-sm text-slate-500">Loading...</main>}>
      <LoginForm />
    </Suspense>
  );
}
