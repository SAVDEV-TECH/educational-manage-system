import Link from "next/link";
import { GoogleSignIn } from "@/components/GoogleSignIn";
import {
  BrandLogo,
  IconArrowRight,
  IconAward,
  IconBook,
  IconChart,
  IconCheck,
  IconClipboard,
  IconGraduation,
  IconHeart,
  IconShieldCheck,
  IconUsers,
  IconWallet,
} from "@/components/Icons";

const CAPABILITIES = [
  {
    icon: <IconShieldCheck size={20} />,
    accent: "bg-indigo-50 text-indigo-600 ring-indigo-100",
    title: "Strict Multi-Tenant Isolation",
    desc: "Every academy runs inside an isolated tenant boundary backed by server-verified memberships, PostgreSQL RLS, TOTP MFA, and immutable audit logs.",
  },
  {
    icon: <IconWallet size={20} />,
    accent: "bg-emerald-50 text-emerald-600 ring-emerald-100",
    title: "NGN Kobo Billing & Paystack Splits",
    desc: "Sell rolling passes or fixed-cohort bundles with automatic Paystack subaccount settlements plus maker-checker verification for bank transfers.",
  },
  {
    icon: <IconBook size={20} />,
    accent: "bg-violet-50 text-violet-600 ring-violet-100",
    title: "Curriculum Studio & Signed Media",
    desc: "Organize modules, lessons, free previews, and worksheets with short-lived signed Cloudflare Stream playback and private R2 storage.",
  },
  {
    icon: <IconClipboard size={20} />,
    accent: "bg-amber-50 text-amber-600 ring-amber-100",
    title: "Auto & Manual Assessments",
    desc: "Run timed quizzes, exams, and assignments with instant MCQ/True-False grading, teacher short-answer rubrics, and answer-key protection.",
  },
  {
    icon: <IconAward size={20} />,
    accent: "bg-sky-50 text-sky-600 ring-sky-100",
    title: "Verifiable Certificates",
    desc: "Issue public verification codes gated on 100% lesson completion and passed exams — with instant revocation if a payment is refunded or disputed.",
  },
  {
    icon: <IconHeart size={20} />,
    accent: "bg-rose-50 text-rose-600 ring-rose-100",
    title: "Linked Parent / Guardian Oversight",
    desc: "Parents purchase packages for their wards and monitor watch time, lesson progress, and active enrolments with strict linked-child privacy.",
  },
];

const ROLES = [
  {
    role: "Institution Owners",
    badge: "Governance",
    points: ["Custom branding & domain colours", "Revenue, completion & pass-rate analytics", "Staff invitations & owner-role protection"],
  },
  {
    role: "Teachers & TAs",
    badge: "Scoped Access",
    points: ["Per-course assignment isolation", "Curriculum builder & question banks", "Short-answer grading queue & feedback"],
  },
  {
    role: "Students & Guardians",
    badge: "Learning",
    points: ["Entitlement-gated HD lesson player", "Automatic progress & watch-time sync", "Verifiable certificates & live inbox alerts"],
  },
  {
    role: "Finance & Platform Ops",
    badge: "Compliance",
    points: ["Two-step offline receipt maker-checker", "Instant refund & chargeback revocations", "Cross-tenant soft-freeze & audit explorer"],
  },
];

export default function HomePage() {
  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-900">
      <GoogleSignIn oneTapOnly enableOneTap />
      {/* Sticky Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-200/70 bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-6">
          <Link href="/">
            <BrandLogo />
          </Link>

          <nav className="hidden items-center gap-7 text-sm font-medium text-slate-600 md:flex">
            <a href="#capabilities" className="transition hover:text-slate-900">
              Platform
            </a>
            <a href="#roles" className="transition hover:text-slate-900">
              Built For Teams
            </a>
            <Link href="/t/acme-academy/dashboard" className="transition hover:text-slate-900">
              Live Demo
            </Link>
            <Link href="/platform" className="transition hover:text-slate-900">
              Platform Console
            </Link>
          </nav>

          <div className="flex items-center gap-2.5">
            <Link
              href="/login"
              className="rounded-xl px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 hover:text-slate-900"
            >
              Sign in
            </Link>
            <Link
              href="/register"
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm shadow-indigo-600/20 transition hover:bg-indigo-700"
            >
              Launch Academy
              <IconArrowRight size={15} />
            </Link>
          </div>
        </div>
      </header>

      {/* Dark Executive Hero */}
      <section className="relative overflow-hidden bg-[#0b1120] text-white">
        <div className="pointer-events-none absolute inset-0 bg-dark-grid opacity-70" />
        <div className="pointer-events-none absolute -top-32 left-1/2 h-[420px] w-[720px] -translate-x-1/2 rounded-full bg-indigo-600/25 blur-3xl" />
        <div className="pointer-events-none absolute right-0 bottom-0 h-72 w-72 rounded-full bg-emerald-500/15 blur-3xl" />

        <div className="relative mx-auto max-w-7xl px-6 py-20 lg:py-24">
          <div className="grid items-center gap-12 lg:grid-cols-12">
            {/* Hero Copy */}
            <div className="space-y-6 lg:col-span-6">
              <div className="inline-flex items-center gap-2 rounded-full border border-indigo-400/25 bg-indigo-500/10 px-3.5 py-1 text-xs font-semibold text-indigo-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                Built for Nigerian Academies, Schools &amp; Exam Centres
              </div>

              <h1 className="text-4xl font-extrabold leading-[1.1] tracking-tight text-white sm:text-5xl">
                The operating system for{" "}
                <span className="bg-gradient-to-r from-indigo-400 via-sky-300 to-emerald-300 bg-clip-text text-transparent">
                  modern multi-tenant academies.
                </span>
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-slate-300 sm:text-lg">
                Launch isolated learning workspaces in minutes — complete with structured courses,
                NGN Paystack &amp; offline receipt billing, graded assessments, verifiable
                certificates, and parent oversight.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Link
                  href="/register"
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-600/30 transition hover:bg-indigo-500"
                >
                  Create Your Academy
                  <IconArrowRight size={16} />
                </Link>
                <Link
                  href="/login"
                  className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/[0.06] px-6 py-3 text-sm font-semibold text-white backdrop-blur-xs transition hover:bg-white/[0.12]"
                >
                  Explore Live Demo
                </Link>
              </div>

              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-3 text-xs text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <IconCheck size={14} className="text-emerald-400" /> PostgreSQL RLS Isolation
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <IconCheck size={14} className="text-emerald-400" /> Paystack Subaccount Splits
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <IconCheck size={14} className="text-emerald-400" /> TOTP MFA &amp; Audit Logs
                </span>
              </div>
            </div>

            {/* Interactive-looking Executive Workspace Preview Mockup */}
            <div className="lg:col-span-6">
              <div className="rounded-2xl border border-white/10 bg-slate-900/80 p-4 shadow-2xl shadow-black/50 backdrop-blur-md">
                {/* Window Chrome */}
                <div className="mb-4 flex items-center justify-between border-b border-white/10 pb-3">
                  <div className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-rose-400/80" />
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-400/80" />
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/80" />
                  </div>
                  <div className="rounded-md bg-white/[0.06] px-3 py-1 font-mono text-[11px] text-slate-400">
                    acme-academy · Overview &amp; Revenue
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> LIVE
                  </span>
                </div>

                {/* KPI Strip */}
                <div className="grid grid-cols-3 gap-3">
                  <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3.5">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Net Revenue
                    </div>
                    <div className="mt-1.5 text-lg font-bold text-white tabular-nums">₦950,000</div>
                    <div className="mt-1 text-[11px] text-emerald-400">+18.4% this term</div>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3.5">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Active Learners
                    </div>
                    <div className="mt-1.5 text-lg font-bold text-white tabular-nums">1,248</div>
                    <div className="mt-1 text-[11px] text-indigo-300">94% pass rate</div>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3.5">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Certificates
                    </div>
                    <div className="mt-1.5 text-lg font-bold text-white tabular-nums">386</div>
                    <div className="mt-1 text-[11px] text-sky-300">100% verifiable</div>
                  </div>
                </div>

                {/* Course Progress Rows */}
                <div className="mt-4 space-y-2.5 rounded-xl border border-white/10 bg-white/[0.03] p-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-white">WAEC Physics Intensive</span>
                    <span className="font-mono text-[11px] text-emerald-300">PUBLISHED · 86% avg</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-white/10">
                    <div className="h-full w-[86%] rounded-full bg-gradient-to-r from-indigo-500 to-emerald-400" />
                  </div>
                  <div className="flex items-center justify-between pt-1 text-xs">
                    <span className="font-semibold text-white">JAMB Mathematics Mastery</span>
                    <span className="font-mono text-[11px] text-indigo-300">PUBLISHED · 72% avg</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-white/10">
                    <div className="h-full w-[72%] rounded-full bg-gradient-to-r from-indigo-500 to-sky-400" />
                  </div>
                </div>

                {/* Verification Toast */}
                <div className="mt-4 flex items-center justify-between rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-3">
                  <div className="flex items-center gap-2.5">
                    <IconAward size={18} className="text-emerald-400" />
                    <div className="text-xs">
                      <div className="font-semibold text-white">Paystack Split Settled</div>
                      <div className="text-[11px] text-emerald-200/80">
                        Subaccount ACCT_acmeDemo01 · Entitlement unlocked automatically
                      </div>
                    </div>
                  </div>
                  <span className="font-mono text-[11px] font-semibold text-emerald-300">
                    ₦10,000
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Metrics Strip */}
      <section className="border-b border-slate-200/80 bg-white">
        <div className="mx-auto grid max-w-7xl grid-cols-2 gap-6 px-6 py-8 md:grid-cols-4">
          {[
            { value: "10", label: "Canonical RBAC Roles", icon: <IconUsers size={16} /> },
            { value: "100%", label: "NGN Kobo Precision Ledger", icon: <IconWallet size={16} /> },
            { value: "RLS", label: "Postgres Row-Level Isolation", icon: <IconShieldCheck size={16} /> },
            { value: "Live", label: "Public Certificate Registry", icon: <IconChart size={16} /> },
          ].map((stat) => (
            <div key={stat.label} className="flex items-center gap-3.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 ring-1 ring-indigo-100">
                {stat.icon}
              </div>
              <div>
                <div className="text-xl font-extrabold tracking-tight text-slate-900">
                  {stat.value}
                </div>
                <div className="text-xs font-medium text-slate-500">{stat.label}</div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Capabilities Grid */}
      <section id="capabilities" className="mx-auto max-w-7xl px-6 py-20">
        <div className="max-w-2xl">
          <span className="text-xs font-bold uppercase tracking-widest text-indigo-600">
            End-to-End Architecture
          </span>
          <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-slate-900">
            Everything an institution needs to teach, collect fees, and issue credentials.
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-600">
            Designed around real operational constraints — offline transfers alongside instant card
            checkouts, soft-freeze continuity for paid students, and guardian visibility.
          </p>
        </div>

        <div className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {CAPABILITIES.map((cap) => (
            <div
              key={cap.title}
              className="group rounded-2xl border border-slate-200/80 bg-white p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all duration-200 hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-[0_10px_30px_rgba(15,23,42,0.06)]"
            >
              <div
                className={`flex h-11 w-11 items-center justify-center rounded-xl ring-1 ring-inset ${cap.accent}`}
              >
                {cap.icon}
              </div>
              <h3 className="mt-4 text-base font-bold tracking-tight text-slate-900">
                {cap.title}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{cap.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Built for Every Role */}
      <section id="roles" className="border-y border-slate-200/80 bg-white py-20">
        <div className="mx-auto max-w-7xl px-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-2xl">
              <span className="text-xs font-bold uppercase tracking-widest text-indigo-600">
                Role-Specific Portals
              </span>
              <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-slate-900">
                One global identity. Tailored experiences for every stakeholder.
              </h2>
            </div>
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-600 hover:text-indigo-700"
            >
              Test all 6 demo roles
              <IconArrowRight size={15} />
            </Link>
          </div>

          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {ROLES.map((item) => (
              <div
                key={item.role}
                className="rounded-2xl border border-slate-200/80 bg-slate-50/50 p-6"
              >
                <span className="inline-flex rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-700 ring-1 ring-slate-200">
                  {item.badge}
                </span>
                <h3 className="mt-3 text-base font-bold text-slate-900">{item.role}</h3>
                <ul className="mt-4 space-y-2.5 text-xs text-slate-600">
                  {item.points.map((pt) => (
                    <li key={pt} className="flex items-start gap-2">
                      <IconCheck size={14} className="mt-0.5 shrink-0 text-emerald-600" />
                      <span>{pt}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Bottom CTA Banner */}
      <section className="mx-auto max-w-7xl px-6 py-16">
        <div className="relative overflow-hidden rounded-3xl bg-[#0b1120] px-8 py-12 text-white shadow-xl sm:px-12">
          <div className="pointer-events-none absolute -top-20 -right-20 h-72 w-72 rounded-full bg-indigo-500/30 blur-3xl" />
          <div className="relative flex flex-wrap items-center justify-between gap-6">
            <div className="max-w-xl">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-indigo-300">
                <IconGraduation size={16} /> Ready to launch your academy?
              </div>
              <h2 className="mt-2 text-2xl font-extrabold tracking-tight sm:text-3xl">
                Spin up an isolated workspace or sign in to the seeded Acme Academy demo.
              </h2>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link
                href="/register"
                className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-bold text-slate-900 transition hover:bg-slate-100"
              >
                Create Academy
                <IconArrowRight size={15} />
              </Link>
              <Link
                href="/platform"
                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/10"
              >
                Platform Console
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-slate-200/80 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-8 text-xs text-slate-500">
          <BrandLogo />
          <div className="flex flex-wrap items-center gap-6">
            <Link href="/login" className="hover:text-slate-900">
              Sign in
            </Link>
            <Link href="/register" className="hover:text-slate-900">
              Register
            </Link>
            <Link href="/security" className="hover:text-slate-900">
              Account &amp; MFA
            </Link>
            <Link href="/platform" className="hover:text-slate-900">
              Platform Ops
            </Link>
            <Link href="/privacy" className="hover:text-slate-900">
              Privacy Policy
            </Link>
            <Link href="/terms" className="hover:text-slate-900">
              Terms
            </Link>
          </div>
          <span>© {new Date().getFullYear()} ScholarGrid · Multi-Tenant LMS</span>
        </div>
      </footer>
    </div>
  );
}
