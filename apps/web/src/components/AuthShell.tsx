import Link from "next/link";
import { BrandLogo, IconCheck, IconShieldCheck, IconWallet, IconAward } from "@/components/Icons";

export interface AuthShellProps {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}

export function AuthShell({ title, subtitle, children }: AuthShellProps) {
  return (
    <div className="grid min-h-screen lg:grid-cols-12">
      {/* Left Executive Brand Panel */}
      <aside className="relative hidden overflow-hidden bg-[#0b1120] text-white lg:col-span-5 lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="pointer-events-none absolute inset-0 bg-dark-grid opacity-80" />
        <div className="pointer-events-none absolute -top-24 -left-24 h-96 w-96 rounded-full bg-indigo-600/25 blur-3xl" />
        <div className="pointer-events-none absolute -right-24 -bottom-24 h-96 w-96 rounded-full bg-emerald-500/15 blur-3xl" />

        <div className="relative z-10">
          <Link href="/">
            <BrandLogo dark />
          </Link>
        </div>

        <div className="relative z-10 max-w-md space-y-8">
          <div className="space-y-3">
            <span className="inline-flex items-center gap-2 rounded-full border border-indigo-400/25 bg-indigo-500/10 px-3 py-1 text-xs font-semibold text-indigo-300">
              Multi-Tenant Academy Operating System
            </span>
            <h2 className="text-3xl font-extrabold leading-tight tracking-tight text-white">
              Run isolated academies, NGN billing, and verified learning at scale.
            </h2>
            <p className="text-sm leading-relaxed text-slate-400">
              Built for modern tutorial centres and schools — combining structured curriculum
              delivery, Paystack split settlements, parent oversight, and tamper-evident
              certificates in one unified platform.
            </p>
          </div>

          <ul className="space-y-4 text-sm text-slate-300">
            <li className="flex items-start gap-3">
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-300 ring-1 ring-indigo-400/20">
                <IconShieldCheck size={16} />
              </span>
              <div>
                <div className="font-semibold text-white">Bank-Grade Multi-Tenancy</div>
                <p className="text-xs text-slate-400">
                  PostgreSQL RLS, TOTP MFA, per-course teacher isolation, and immutable audit trails.
                </p>
              </div>
            </li>
            <li className="flex items-start gap-3">
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/20">
                <IconWallet size={16} />
              </span>
              <div>
                <div className="font-semibold text-white">NGN Kobo Ledger &amp; Paystack Splits</div>
                <p className="text-xs text-slate-400">
                  Instant Paystack checkout plus maker-checker verified offline bank transfer receipts.
                </p>
              </div>
            </li>
            <li className="flex items-start gap-3">
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-violet-500/15 text-violet-300 ring-1 ring-violet-400/20">
                <IconAward size={16} />
              </span>
              <div>
                <div className="font-semibold text-white">Verifiable Completion Credentials</div>
                <p className="text-xs text-slate-400">
                  Public credential verification codes with instant revocation on refunds or chargebacks.
                </p>
              </div>
            </li>
          </ul>
        </div>

        <div className="relative z-10 flex items-center gap-4 border-t border-white/10 pt-6 text-xs text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <IconCheck size={14} className="text-emerald-400" /> NDPR Minor Consent Ready
          </span>
          <span className="inline-flex items-center gap-1.5">
            <IconCheck size={14} className="text-emerald-400" /> Signed Media Delivery
          </span>
        </div>
      </aside>

      {/* Right Clean Form Panel */}
      <main className="flex flex-col justify-between bg-[#f8fafc] px-6 py-8 sm:px-10 lg:col-span-7">
        <div className="flex items-center justify-between lg:justify-end">
          <Link href="/" className="lg:hidden">
            <BrandLogo />
          </Link>
          <Link
            href="/"
            className="text-xs font-semibold text-slate-500 transition hover:text-slate-900"
          >
            ← Back to Home
          </Link>
        </div>

        <div className="mx-auto my-8 w-full max-w-md">
          <div className="mb-6">
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">{title}</h1>
            <p className="mt-1.5 text-sm text-slate-500">{subtitle}</p>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04),0_10px_28px_rgba(15,23,42,0.04)] sm:p-7">
            {children}
          </div>
        </div>

        <p className="text-center text-xs text-slate-400">
          © {new Date().getFullYear()} ScholarGrid Technologies · Multi-Tenant Educational Platform
        </p>
      </main>
    </div>
  );
}
