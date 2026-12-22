"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ApiClientError } from "@edu/api-client";
import type { AuthenticatedUserView } from "@edu/types";
import { Alert, Button } from "@edu/ui";
import { createApiClient } from "@/lib/api";
import { AuthShell } from "@/components/AuthShell";
import { IconArrowRight } from "@/components/Icons";

export default function AcceptInvitePage() {
  const params = useParams<{ token: string }>();
  const router = useRouter();
  const token = decodeURIComponent(params.token);

  const [user, setUser] = useState<AuthenticatedUserView | null>(null);
  const [checking, setChecking] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    createApiClient()
      .me()
      .then((res) => setUser(res.user))
      .catch(() => setUser(null))
      .finally(() => setChecking(false));
  }, []);

  async function handleAccept() {
    setError(null);
    setSubmitting(true);
    try {
      const client = createApiClient();
      const accepted = await client.acceptInvitation({ token });
      const refreshed = await client.me();
      const target = refreshed.user.memberships.find((m) => m.tenantId === accepted.tenantId);
      router.push(target ? `/t/${target.tenantSlug}/dashboard` : "/security");
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? `${err.code}: ${err.message}`
          : "Unable to accept this invitation.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell
      title="Institution Invitation"
      subtitle="Accept your workspace invite to join with your assigned staff or student role."
    >
      <div className="space-y-4">
        {error && <Alert tone="danger">{error}</Alert>}

        {checking ? (
          <div className="space-y-3 py-4">
            <div className="h-4 w-3/4 animate-pulse rounded bg-slate-200" />
            <div className="h-10 w-full animate-pulse rounded-xl bg-slate-100" />
          </div>
        ) : user ? (
          <>
            <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-4 text-xs text-slate-700">
              Signed in as <strong className="text-slate-900">{user.fullName}</strong> (
              <span className="font-mono">{user.email}</span>).
              <p className="mt-1 text-slate-500">
                Confirm this matches the email address that received the invitation.
              </p>
            </div>
            <Button
              type="button"
              size="lg"
              className="w-full"
              disabled={submitting}
              onClick={() => void handleAccept()}
            >
              {submitting ? "Joining workspace..." : "Accept Invitation"}
              {!submitting && <IconArrowRight size={15} />}
            </Button>
            <p className="text-center text-xs text-slate-500">
              Wrong account?{" "}
              <Link
                href={`/login?next=${encodeURIComponent(`/invite/${token}`)}`}
                className="font-semibold text-indigo-600 hover:underline"
              >
                Switch account
              </Link>
            </p>
          </>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-slate-600">
              Sign in with your existing account or create a new account using the invited email
              address.
            </p>
            <div className="flex flex-col gap-2.5 pt-1">
              <Link
                href={`/register?invite=${encodeURIComponent(token)}`}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
              >
                Create Account &amp; Accept
                <IconArrowRight size={15} />
              </Link>
              <Link
                href={`/login?next=${encodeURIComponent(`/invite/${token}`)}`}
                className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Sign In to Accept
              </Link>
            </div>
          </div>
        )}
      </div>
    </AuthShell>
  );
}
