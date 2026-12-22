"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ApiClientError } from "@edu/api-client";
import type { AuthenticatedUserView } from "@edu/types";
import { Alert, Button, Card } from "@edu/ui";
import { createApiClient } from "@/lib/api";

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
    <main className="mx-auto flex min-h-screen max-w-md items-center px-6">
      <Card
        className="w-full"
        title="Institution Invitation"
        description="Accept your workspace invite to join with your assigned role."
      >
        <div className="space-y-4">
          {error && <Alert tone="danger">{error}</Alert>}

          {checking ? (
            <p className="text-sm text-slate-500">Checking your session...</p>
          ) : user ? (
            <>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                Signed in as <strong>{user.fullName}</strong> ({user.email}).
                <br />
                Make sure this matches the invited email address.
              </div>
              <Button
                type="button"
                className="w-full"
                disabled={submitting}
                onClick={() => void handleAccept()}
              >
                {submitting ? "Joining workspace..." : "Accept Invitation"}
              </Button>
              <p className="text-center text-xs text-slate-500">
                Wrong account?{" "}
                <Link
                  href={`/login?next=${encodeURIComponent(`/invite/${token}`)}`}
                  className="font-semibold text-slate-900 underline"
                >
                  Switch account
                </Link>
              </p>
            </>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-slate-600">
                Sign in with your existing account or create a new account using the email address
                that received this invitation.
              </p>
              <div className="flex flex-col gap-2">
                <Link
                  href={`/register?invite=${encodeURIComponent(token)}`}
                  className="rounded-lg bg-slate-900 px-4 py-2.5 text-center text-sm font-medium text-white hover:bg-slate-800"
                >
                  Create Account &amp; Accept
                </Link>
                <Link
                  href={`/login?next=${encodeURIComponent(`/invite/${token}`)}`}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-center text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Sign In to Accept
                </Link>
              </div>
            </div>
          )}
        </div>
      </Card>
    </main>
  );
}
