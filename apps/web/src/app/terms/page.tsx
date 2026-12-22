import Link from "next/link";
import { BrandLogo } from "@/components/Icons";

export default function TermsOfServicePage() {
  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-6">
          <Link href="/">
            <BrandLogo />
          </Link>
          <div className="flex items-center gap-3 text-xs font-semibold">
            <Link href="/privacy" className="text-slate-600 hover:text-slate-900">
              Privacy Policy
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
          <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">
            Terms of Service
          </h1>
          <p className="mt-2 text-sm text-slate-500">
            Effective Date: December 22, 2026 · ScholarGrid Multi-Tenant Educational Platform
          </p>

          <div className="mt-8 space-y-6 text-sm leading-relaxed text-slate-600">
            <section>
              <h2 className="text-base font-bold text-slate-900">1. Platform Scope</h2>
              <p className="mt-2">
                ScholarGrid provides multi-tenant software infrastructure enabling independent
                academies and tutorial centres to host courses, run assessments, collect NGN tuition
                packages, and issue verifiable completion certificates.
              </p>
            </section>

            <section>
              <h2 className="text-base font-bold text-slate-900">
                2. Accounts, Roles &amp; Security
              </h2>
              <p className="mt-2">
                You are responsible for safeguarding your credentials and enabling TOTP multi-factor
                authentication on privileged owner, finance, and operator accounts.
              </p>
            </section>

            <section>
              <h2 className="text-base font-bold text-slate-900">
                3. Payments, Refunds &amp; Credentials
              </h2>
              <p className="mt-2">
                Package access is granted upon verified Paystack settlement or finance approval of
                offline payment receipts. If a payment is refunded or reversed via chargeback, the
                associated course entitlement and any certificate issued under that entitlement are
                revoked automatically.
              </p>
            </section>

            <section>
              <h2 className="text-base font-bold text-slate-900">4. Contact</h2>
              <p className="mt-2">
                Questions regarding these terms may be sent to{" "}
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
