"use client";

import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ApiClientError } from "@edu/api-client";
import { Alert, Button, Input } from "@edu/ui";
import { createApiClient } from "@/lib/api";
import { AuthShell } from "@/components/AuthShell";
import { GoogleSignIn } from "@/components/GoogleSignIn";
import { IconArrowRight } from "@/components/Icons";

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

function isUnder13Dob(dob: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) return false;
  const parsed = new Date(`${dob}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return false;
  const now = new Date();
  let age = now.getUTCFullYear() - parsed.getUTCFullYear();
  const m = now.getUTCMonth() - parsed.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < parsed.getUTCDate())) {
    age -= 1;
  }
  return age < 13;
}

function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const inviteToken = searchParams.get("invite") ?? "";

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [guardianConsentToken, setGuardianConsentToken] = useState("");

  const [createAcademy, setCreateAcademy] = useState(!inviteToken);
  const [academyName, setAcademyName] = useState("");
  const [academySlug, setAcademySlug] = useState("");

  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const isMinor = useMemo(() => isUnder13Dob(dateOfBirth), [dateOfBirth]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const client = createApiClient();
      await client.register({
        fullName,
        email,
        password,
        ...(dateOfBirth ? { dateOfBirth } : {}),
        ...(isMinor && guardianConsentToken ? { guardianConsentToken } : {}),
      });

      if (inviteToken) {
        await client.acceptInvitation({ token: inviteToken });
        const me = await client.me();
        const first = me.user.memberships[0];
        router.push(first ? `/t/${first.tenantSlug}/dashboard` : "/security");
        return;
      }

      if (createAcademy && academyName.trim()) {
        const slug = academySlug.trim() || slugify(academyName);
        const tenant = await client.createTenant({
          name: academyName.trim(),
          slug,
          currency: "NGN",
          timezone: "Africa/Lagos",
          planCode: "starter",
        });
        router.push(`/t/${tenant.slug}/dashboard`);
        return;
      }

      router.push("/security");
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? `${err.code}: ${err.message}`
          : "Unable to complete registration.",
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell
      title={inviteToken ? "Accept your invitation" : "Create your account"}
      subtitle={
        inviteToken
          ? "Set up your global account to join your invited institution workspace."
          : "Sign up with Google One Tap or create an account to launch your academy."
      }
    >
      <GoogleSignIn mode="signup" enableOneTap inviteToken={inviteToken || null} />

      <div className="my-5 flex items-center gap-3">
        <div className="h-px flex-1 bg-slate-200" />
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          or register with email
        </span>
        <div className="h-px flex-1 bg-slate-200" />
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <Alert tone="danger">{error}</Alert>}

        <div>
          <label className="mb-1.5 block text-xs font-semibold text-slate-700" htmlFor="fullName">
            Full Name
          </label>
          <Input
            id="fullName"
            required
            minLength={2}
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Chidi Okonkwo"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-semibold text-slate-700" htmlFor="email">
            Work or Personal Email
          </label>
          <Input
            id="email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@academy.ng"
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700" htmlFor="password">
              Password (8+ chars)
            </label>
            <Input
              id="password"
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700" htmlFor="dob">
              Date of Birth (optional)
            </label>
            <Input
              id="dob"
              type="date"
              value={dateOfBirth}
              onChange={(e) => setDateOfBirth(e.target.value)}
            />
          </div>
        </div>

        {isMinor && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3.5">
            <p className="mb-2 text-xs font-semibold text-amber-950">
              Under-13 Protection: Verified parent/guardian consent token is required.
            </p>
            <Input
              required
              minLength={10}
              value={guardianConsentToken}
              onChange={(e) => setGuardianConsentToken(e.target.value)}
              placeholder="Guardian consent reference token"
            />
          </div>
        )}

        {!inviteToken && (
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
            <label className="flex cursor-pointer items-center gap-2.5 text-xs font-bold text-slate-800">
              <input
                type="checkbox"
                checked={createAcademy}
                onChange={(e) => setCreateAcademy(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              Launch a new Institution / Tutorial Academy workspace
            </label>
            {createAcademy && (
              <div className="mt-3 space-y-2.5">
                <Input
                  required
                  minLength={3}
                  value={academyName}
                  onChange={(e) => {
                    setAcademyName(e.target.value);
                    if (!academySlug) setAcademySlug(slugify(e.target.value));
                  }}
                  placeholder="Institution Name (e.g. Victoria Island STEM Hub)"
                />
                <div className="relative">
                  <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 font-mono text-xs text-slate-400">
                    /t/
                  </span>
                  <Input
                    required
                    minLength={3}
                    value={academySlug}
                    onChange={(e) => setAcademySlug(slugify(e.target.value))}
                    placeholder="workspace-slug"
                    className="pl-10 font-mono text-xs"
                  />
                </div>
              </div>
            )}
          </div>
        )}

        <Button type="submit" size="lg" className="w-full" disabled={loading}>
          {loading
            ? "Creating account..."
            : inviteToken
              ? "Create Account & Accept Invite"
              : createAcademy
                ? "Create Account & Launch Academy"
                : "Create Account"}
          {!loading && <IconArrowRight size={15} />}
        </Button>

        <p className="pt-1 text-center text-xs text-slate-500">
          Already have an account?{" "}
          <Link href="/login" className="font-semibold text-indigo-600 hover:underline">
            Sign in
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={<main className="p-8 text-center text-sm text-slate-500">Loading...</main>}>
      <RegisterForm />
    </Suspense>
  );
}
