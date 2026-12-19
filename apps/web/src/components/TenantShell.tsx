"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Badge } from "@edu/ui";
import type { TenantView } from "@edu/types";

export interface TenantShellProps {
  slug: string;
  tenant: TenantView | null;
  children: React.ReactNode;
}

export function TenantShell({ slug, tenant, children }: TenantShellProps) {
  const pathname = usePathname();

  const navItems = [
    { href: `/t/${slug}/dashboard`, label: "Overview" },
    { href: `/t/${slug}/learn`, label: "My Learning" },
    { href: `/t/${slug}/guardian`, label: "Guardian Portal" },
    { href: `/t/${slug}/courses`, label: "Courses & Curriculum" },
    { href: `/t/${slug}/packages`, label: "Packages & Checkout" },
    { href: `/t/${slug}/admin/finance`, label: "Finance & Payments" },
    { href: `/t/${slug}/admin/users`, label: "Users & Invitations" },
    { href: `/t/${slug}/admin/guardians`, label: "Guardian Links" },
    { href: `/t/${slug}/admin/settings`, label: "Settings & Branding" },
    { href: `/t/${slug}/admin/audit`, label: "Audit Logs" },
  ];

  const primaryColor = tenant?.branding.primaryColor ?? "#0f172a";

  return (
    <div className="min-h-screen bg-slate-50">
      <header
        className="border-b border-slate-200 bg-white"
        style={{ borderTopWidth: "4px", borderTopColor: primaryColor }}
      >
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            {tenant?.branding.logoUrl ? (
              <img
                src={tenant.branding.logoUrl}
                alt={tenant.name}
                className="h-9 w-9 rounded-lg border border-slate-200 object-cover"
              />
            ) : (
              <div
                className="flex h-9 w-9 items-center justify-center rounded-lg text-sm font-bold text-white"
                style={{ backgroundColor: primaryColor }}
              >
                {(tenant?.name ?? slug).slice(0, 2).toUpperCase()}
              </div>
            )}
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-lg font-bold text-slate-900">
                  {tenant?.name ?? `Workspace: ${slug}`}
                </h1>
                {tenant && (
                  <Badge
                    tone={
                      tenant.status === "ACTIVE"
                        ? "success"
                        : tenant.status === "SOFT_FROZEN"
                          ? "warning"
                          : "danger"
                    }
                  >
                    {tenant.status}
                  </Badge>
                )}
              </div>
              <p className="text-xs text-slate-500">
                {tenant?.branding.tagline ? `${tenant.branding.tagline} • ` : ""}
                <code>{slug}</code> • {tenant?.currency ?? "NGN"} • {tenant?.timezone ?? "Africa/Lagos"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/platform"
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              Platform Admin
            </Link>
            <Link
              href="/login"
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Switch Account
            </Link>
          </div>
        </div>

        <nav className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-6">
          {navItems.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`border-b-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap transition ${
                  active
                    ? "border-slate-900 text-slate-900"
                    : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-8">{children}</main>
    </div>
  );
}
