"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ApiClientError } from "@edu/api-client";
import { Button, Card } from "@edu/ui";
import { createApiClient } from "@/lib/api";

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

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const client = createApiClient();
      const result = await client.login({
        email,
        password,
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

  return (
    <main className="mx-auto flex min-h-screen max-w-md items-center px-6">
      <Card
        className="w-full"
        title="Sign in"
        description="Access your institution workspace with your global account."
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700" htmlFor="email">
              Email
            </label>
            <input
              id="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
              placeholder="owner@acme.local"
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label className="block text-sm font-medium text-slate-700" htmlFor="password">
                Password
              </label>
              <Link
                href="/forgot-password"
                className="text-xs font-medium text-indigo-700 hover:underline"
              >
                Forgot password?
              </Link>
            </div>
            <input
              id="password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
            />
          </div>

          {needsMfa && (
            <div>
              <label className="block text-sm font-medium text-slate-700" htmlFor="totp">
                6-digit MFA Code
              </label>
              <input
                id="totp"
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tracking-widest focus:border-slate-900 focus:outline-none"
                placeholder="123456"
              />
            </div>
          )}

          {error && (
            <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {error}
            </p>
          )}

          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? "Signing in..." : "Sign in"}
          </Button>

          <p className="text-center text-xs text-slate-600">
            New to the platform?{" "}
            <Link href="/register" className="font-semibold text-slate-900 underline">
              Create account or launch an academy
            </Link>
          </p>
        </form>
      </Card>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<main className="p-8 text-center text-sm text-slate-500">Loading...</main>}>
      <LoginForm />
    </Suspense>
  );
}
