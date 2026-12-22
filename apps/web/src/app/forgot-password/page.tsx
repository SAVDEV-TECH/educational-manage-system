"use client";

import { useState } from "react";
import Link from "next/link";
import { ApiClientError } from "@edu/api-client";
import { Alert, Button, Card, Input } from "@edu/ui";
import { createApiClient } from "@/lib/api";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [submittedMessage, setSubmittedMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmittedMessage(null);
    setLoading(true);
    try {
      const res = await createApiClient().forgotPassword({ email });
      setSubmittedMessage(res.message);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Request failed.",
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md items-center px-6">
      <Card
        className="w-full"
        title="Forgot Password"
        description="Enter your account email and we will send you a one-time reset link."
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && <Alert tone="danger">{error}</Alert>}
          {submittedMessage && <Alert tone="success">{submittedMessage}</Alert>}

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700" htmlFor="email">
              Account Email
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

          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? "Sending link..." : "Send Reset Link"}
          </Button>

          <p className="text-center text-xs text-slate-600">
            Remembered it?{" "}
            <Link href="/login" className="font-semibold text-slate-900 underline">
              Back to Sign in
            </Link>
          </p>
        </form>
      </Card>
    </main>
  );
}
