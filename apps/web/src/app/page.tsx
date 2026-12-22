import Link from "next/link";
import { Badge, Card } from "@edu/ui";

export default function HomePage() {
  return (
    <main className="mx-auto max-w-5xl px-6 py-16">
      <div className="flex flex-col gap-4">
        <Badge tone="brand">Production-Ready SaaS · Phases 1–7</Badge>
        <h1 className="text-4xl font-bold tracking-tight text-slate-900">
          Multi-Tenant Educational Platform
        </h1>
        <p className="max-w-2xl text-lg text-slate-600">
          Manage structured learning programmes, NGN learning packages, Paystack &amp; offline
          payments, and role-based access control across isolated tutorial centres.
        </p>
        <div className="mt-2 flex flex-wrap gap-3">
          <Link
            href="/login"
            className="inline-flex items-center rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800"
          >
            Sign in to Workspace
          </Link>
          <Link
            href="/register"
            className="inline-flex items-center rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-700"
          >
            Create Account / Launch Academy
          </Link>
          <Link
            href="/t/acme-academy/dashboard"
            className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50"
          >
            Open Demo Tenant (acme-academy)
          </Link>
          <Link
            href="/platform"
            className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50"
          >
            Platform Super-Admin Console
          </Link>
        </div>
      </div>

      <div className="mt-12 grid gap-6 md:grid-cols-3">
        <Card
          title="Tenant Isolation"
          description="Server-verified membership + PostgreSQL RLS defence in depth."
        >
          <p className="text-sm text-slate-600">
            Global user accounts resolve into tenant workspaces via slug or header and are verified
            against active memberships on every request.
          </p>
        </Card>
        <Card
          title="Server-Enforced RBAC"
          description="Global platform roles and multi-role tenant memberships."
        >
          <p className="text-sm text-slate-600">
            Supports 10 canonical roles, TOTP MFA for privileged operators, and per-course scoping
            for teachers and teaching assistants.
          </p>
        </Card>
        <Card
          title="Commercial Readiness"
          description="NGN minor-unit ledger & Paystack Subaccount architecture."
        >
          <p className="text-sm text-slate-600">
            Separates Institution SaaS subscriptions, student learning packages, and course
            enrolments with soft-freeze protections.
          </p>
        </Card>
      </div>
    </main>
  );
}
