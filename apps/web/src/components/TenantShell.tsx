"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Badge, Button } from "@edu/ui";
import type { NotificationFeedView, TenantView } from "@edu/types";
import { createApiClient } from "@/lib/api";

export interface TenantShellProps {
  slug: string;
  tenant: TenantView | null;
  children: React.ReactNode;
}

export function TenantShell({ slug, tenant, children }: TenantShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [notifOpen, setNotifOpen] = useState(false);
  const [feed, setFeed] = useState<NotificationFeedView | null>(null);

  useEffect(() => {
    let active = true;
    createApiClient(slug)
      .listNotifications(slug)
      .then((res) => {
        if (active) setFeed(res);
      })
      .catch(() => {
        // Ignore when unauthenticated
      });
    return () => {
      active = false;
    };
  }, [slug, pathname]);

  async function handleMarkAllRead() {
    try {
      await createApiClient(slug).markAllNotificationsRead(slug);
      const refreshed = await createApiClient(slug).listNotifications(slug);
      setFeed(refreshed);
    } catch {
      // Ignore
    }
  }

  const navItems = [
    { href: `/t/${slug}/dashboard`, label: "Overview" },
    { href: `/t/${slug}/learn`, label: "My Learning" },
    { href: `/t/${slug}/assessments`, label: "Assessments" },
    { href: `/t/${slug}/certificates`, label: "Certificates" },
    { href: `/t/${slug}/guardian`, label: "Guardian" },
    { href: `/t/${slug}/courses`, label: "Courses" },
    { href: `/t/${slug}/packages`, label: "Packages" },
    { href: `/t/${slug}/admin/finance`, label: "Finance" },
    { href: `/t/${slug}/admin/analytics`, label: "Analytics" },
    { href: `/t/${slug}/admin/users`, label: "Users" },
    { href: `/t/${slug}/admin/guardians`, label: "Links" },
    { href: `/t/${slug}/admin/settings`, label: "Settings" },
    { href: `/t/${slug}/admin/audit`, label: "Audit" },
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
                <code>{slug}</code> • {tenant?.currency ?? "NGN"} •{" "}
                {tenant?.timezone ?? "Africa/Lagos"}
              </p>
            </div>
          </div>

          <div className="relative flex items-center gap-2">
            <button
              type="button"
              onClick={() => setNotifOpen((o) => !o)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              Inbox {feed && feed.unreadCount > 0 ? `(${feed.unreadCount})` : ""}
            </button>

            <Link
              href="/security"
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              Account &amp; MFA
            </Link>
            <Link
              href="/platform"
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              Platform
            </Link>
            <button
              type="button"
              onClick={async () => {
                try {
                  await createApiClient(slug).logout();
                } finally {
                  router.push("/login");
                }
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Sign out
            </button>

            {notifOpen && (
              <div className="absolute top-10 right-0 z-30 w-80 rounded-xl border border-slate-200 bg-white p-4 shadow-lg">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900">Notifications</span>
                  {feed && feed.unreadCount > 0 && (
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => void handleMarkAllRead()}
                      className="px-2 py-0.5 text-[11px]"
                    >
                      Mark all read
                    </Button>
                  )}
                </div>
                {!feed || feed.items.length === 0 ? (
                  <p className="text-xs text-slate-500">No notifications yet.</p>
                ) : (
                  <ul className="max-h-64 space-y-2 overflow-y-auto">
                    {feed.items.slice(0, 10).map((n) => (
                      <li
                        key={n.id}
                        className={`rounded-lg border px-2.5 py-2 text-xs ${
                          n.readAt
                            ? "border-slate-100 bg-white text-slate-600"
                            : "border-indigo-100 bg-indigo-50/60 text-slate-900"
                        }`}
                      >
                        <div className="font-medium">{n.title}</div>
                        <div className="mt-0.5 text-[11px] text-slate-500">{n.body}</div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </div>

        <nav className="mx-auto flex max-w-6xl flex-wrap gap-1 px-6 pb-2.5">
          {navItems.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                  active
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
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
