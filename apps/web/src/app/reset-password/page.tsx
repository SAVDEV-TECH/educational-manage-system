"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ApiClientError } from "@edu/api-client";
import { Alert, Button, Card, Input } from "@edu/ui";
import { createApiClient } from "@/lib/api";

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
    <main className="mx-auto flex min-h-screen max-w-md items-center px-6">
      <Card
        className="w-full"
        title="Reset Password"
        description="Set a new password. All existing sessions will be signed out for security."
      >
        {done ? (
          <div className="space-y-4">
            <Alert tone="success">
              Your password has been updated. You can now sign in with your new password.
            </Alert>
            <Link
              href="/login"
              className="block w-full rounded-lg bg-slate-900 px-4 py-2.5 text-center text-sm font-medium text-white hover:bg-slate-800"
            >
              Sign in
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && <Alert tone="danger">{error}</Alert>}

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="token">
                Reset Token
              </label>
              <Input
                id="token"
                required
                minLength={16}
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="Paste reset token from your email"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="newPw">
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
              <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="confirmPw">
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

            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? "Updating password..." : "Update Password"}
            </Button>
          </form>
        )}
      </Card>
    </main>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<main className="p-8 text-center text-sm text-slate-500">Loading...</main>}>
      <ResetPasswordForm />
    </Suspense>
  );
}
