import Link from "next/link";
import { BrandLogo, IconShieldCheck } from "@/components/Icons";

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-6">
          <Link href="/">
            <BrandLogo />
          </Link>
          <div className="flex items-center gap-3 text-xs font-semibold">
            <Link href="/terms" className="text-slate-600 hover:text-slate-900">
              Terms of Service
            </Link>
            <Link
              href="/login"
              className="rounded-xl bg-indigo-600 px-3.5 py-2 text-white hover:bg-indigo-700"
            >
              Sign in
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-6 py-12">
        <div className="rounded-3xl border border-slate-200/80 bg-white p-8 shadow-sm sm:p-10">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700 ring-1 ring-indigo-100">
            <IconShieldCheck size={14} /> Privacy &amp; Data Protection
          </div>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900">
            Privacy Policy
          </h1>
          <p className="mt-2 text-sm text-slate-500">
            Effective Date: December 22, 2026 · ScholarGrid Multi-Tenant Educational Platform
          </p>

          <div className="mt-8 space-y-6 text-sm leading-relaxed text-slate-600">
            <section>
              <h2 className="text-base font-bold text-slate-900">1. Information We Collect</h2>
              <p className="mt-2">
                When you register an account, launch an academy workspace, or sign in using{" "}
                <strong>Google Sign-In / Google One Tap</strong>, we collect only the basic profile
                information required to operate your account: your full name, verified email
                address, and (when provided) phone number or date of birth for minor protection
                checks. We do not request access to your Google Drive, Gmail, Calendar, or Contacts.
              </p>
            </section>

            <section>
              <h2 className="text-base font-bold text-slate-900">
                2. Multi-Tenant Isolation &amp; Security
              </h2>
              <p className="mt-2">
                Academic records, course progress, assessment attempts, payment ledgers, and
                certificates are strictly scoped per institution tenant using server-verified
                memberships and PostgreSQL Row-Level Security (RLS). Authentication sessions use
                HTTP-only cookies with refresh-token rotation and optional TOTP multi-factor
                authentication (MFA).
              </p>
            </section>

            <section>
              <h2 className="text-base font-bold text-slate-900">
                3. Minor Protection &amp; Guardian Consent (NDPR)
              </h2>
              <p className="mt-2">
                In accordance with the Nigeria Data Protection Act (NDPA / NDPR) and child safety
                best practices, learners under 13 require verified parent or guardian consent before
                account creation. Linked guardians can only view progress and enrolment records for
                explicitly linked wards within the same institution.
              </p>
            </section>

            <section>
              <h2 className="text-base font-bold text-slate-900">
                4. Payments &amp; Third-Party Processors
              </h2>
              <p className="mt-2">
                Online payments are processed securely by Paystack; ScholarGrid never stores raw
                debit/credit card numbers. Offline transfer receipts and course media are stored in
                private tenant-scoped cloud storage accessed only via short-lived signed URLs.
              </p>
            </section>

            <section>
              <h2 className="text-base font-bold text-slate-900">
                5. Certificate Verification &amp; Contact
              </h2>
              <p className="mt-2">
                Public certificate verification links display only the recipient&apos;s name,
                completed course title, issuing institution, issue date, and validity status. For
                privacy, data export, or account deletion requests, contact{" "}
                <a
                  href="mailto:savde388@gmail.com"
                  className="font-semibold text-indigo-600 hover:underline"
                >
                  savde388@gmail.com
                </a>
                .
              </p>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
