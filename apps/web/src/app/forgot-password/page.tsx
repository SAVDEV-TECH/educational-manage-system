"use client";

import { useState } from "react";
import Link from "next/link";
import { ApiClientError } from "@edu/api-client";
import { Alert, Button, Input } from "@edu/ui";
import { createApiClient } from "@/lib/api";
import { AuthShell } from "@/components/AuthShell";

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
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Request failed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell
      title="Reset your password"
      subtitle="Enter your account email and we'll dispatch a secure one-time recovery link."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <Alert tone="danger">{error}</Alert>}
        {submittedMessage && <Alert tone="success">{submittedMessage}</Alert>}

        <div>
          <label className="mb-1.5 block text-xs font-semibold text-slate-700" htmlFor="email">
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

        <Button type="submit" size="lg" className="w-full" disabled={loading}>
          {loading ? "Sending recovery link..." : "Send Recovery Link"}
        </Button>

        <p className="pt-1 text-center text-xs text-slate-500">
          Remembered your password?{" "}
          <Link href="/login" className="font-semibold text-indigo-600 hover:underline">
            Back to Sign in
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}
