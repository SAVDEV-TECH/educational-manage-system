"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ApiClientError } from "@edu/api-client";
import { Alert, Button, Input } from "@edu/ui";
import { createApiClient } from "@/lib/api";
import { AuthShell } from "@/components/AuthShell";

function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const [token, setToken] = useState(searchParams.get("token") ?? "");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setLoading(true);
    try {
      await createApiClient().resetPassword({ token, newPassword });
      setDone(true);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Password reset failed.",
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell
      title="Set a new password"
      subtitle="Completing a reset automatically revokes all existing sessions for security."
    >
      {done ? (
        <div className="space-y-4">
          <Alert tone="success">
            Your password has been updated. Sign in now with your new credentials.
          </Alert>
          <Link
            href="/login"
            className="block w-full rounded-xl bg-indigo-600 px-4 py-2.5 text-center text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
          >
            Continue to Sign in
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && <Alert tone="danger">{error}</Alert>}

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700" htmlFor="token">
              One-Time Reset Token
            </label>
            <Input
              id="token"
              required
              minLength={16}
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Paste token from your recovery email"
              className="font-mono text-xs"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700" htmlFor="newPw">
              New Password (minimum 8 characters)
            </label>
            <Input
              id="newPw"
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </div>

          <div>
            <label
              className="mb-1.5 block text-xs font-semibold text-slate-700"
              htmlFor="confirmPw"
            >
              Confirm New Password
            </label>
            <Input
              id="confirmPw"
              type="password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </div>

          <Button type="submit" size="lg" className="w-full" disabled={loading}>
            {loading ? "Updating password..." : "Update Password"}
          </Button>
        </form>
      )}
    </AuthShell>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<main className="p-8 text-center text-sm text-slate-500">Loading...</main>}>
      <ResetPasswordForm />
    </Suspense>
  );
}
