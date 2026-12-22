"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Badge, Button } from "@edu/ui";
import type { NotificationFeedView, TenantView } from "@edu/types";
import { createApiClient } from "@/lib/api";
import {
  IconAudit,
  IconAward,
  IconBell,
  IconBook,
  IconChart,
  IconClipboard,
  IconClose,
  IconDashboard,
  IconGraduation,
  IconHeart,
  IconLink,
  IconLogout,
  IconMenu,
  IconPackage,
  IconSettings,
  IconShield,
  IconUsers,
  IconWallet,
} from "@/components/Icons";

export interface TenantShellProps {
  slug: string;
  tenant: TenantView | null;
  children: React.ReactNode;
}

interface NavItem {
  href: string;
  label: string;
  icon: React.ReactNode;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

export function TenantShell({ slug, tenant, children }: TenantShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [notifOpen, setNotifOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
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

  const navGroups: NavGroup[] = useMemo(
    () => [
      {
        label: "Workspace",
        items: [
          { href: `/t/${slug}/dashboard`, label: "Overview", icon: <IconDashboard size={17} /> },
          { href: `/t/${slug}/learn`, label: "My Learning", icon: <IconGraduation size={17} /> },
          { href: `/t/${slug}/assessments`, label: "Assessments", icon: <IconClipboard size={17} /> },
          { href: `/t/${slug}/certificates`, label: "Certificates", icon: <IconAward size={17} /> },
          { href: `/t/${slug}/guardian`, label: "Guardian Portal", icon: <IconHeart size={17} /> },
        ],
      },
      {
        label: "Academic & Billing",
        items: [
          { href: `/t/${slug}/courses`, label: "Courses Studio", icon: <IconBook size={17} /> },
          { href: `/t/${slug}/packages`, label: "Packages & Checkout", icon: <IconPackage size={17} /> },
        ],
      },
      {
        label: "Administration",
        items: [
          { href: `/t/${slug}/admin/finance`, label: "Finance & Ledger", icon: <IconWallet size={17} /> },
          { href: `/t/${slug}/admin/analytics`, label: "Analytics", icon: <IconChart size={17} /> },
          { href: `/t/${slug}/admin/users`, label: "Users & Roles", icon: <IconUsers size={17} /> },
          { href: `/t/${slug}/admin/guardians`, label: "Guardian Links", icon: <IconLink size={17} /> },
          { href: `/t/${slug}/admin/settings`, label: "Branding & Settings", icon: <IconSettings size={17} /> },
          { href: `/t/${slug}/admin/audit`, label: "Audit Trail", icon: <IconAudit size={17} /> },
        ],
      },
    ],
    [slug],
  );

  const activeTitle = useMemo(() => {
    for (const group of navGroups) {
      for (const item of group.items) {
        if (pathname === item.href || pathname.startsWith(`${item.href}/`)) {
          return item.label;
        }
      }
    }
    return "Workspace";
  }, [navGroups, pathname]);

  const primaryColor = tenant?.branding.primaryColor ?? "#4f46e5";

  async function handleSignOut() {
    try {
      await createApiClient(slug).logout();
    } finally {
      router.push("/login");
    }
  }

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#0b1120] text-slate-300">
      {/* Tenant Identity Header */}
      <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
        <Link href={`/t/${slug}/dashboard`} className="flex min-w-0 items-center gap-3">
          {tenant?.branding.logoUrl ? (
            <img
              src={tenant.branding.logoUrl}
              alt={tenant.name}
              className="h-9 w-9 shrink-0 rounded-xl border border-white/15 object-cover"
            />
          ) : (
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold text-white shadow-sm ring-1 ring-white/20"
              style={{ backgroundColor: primaryColor }}
            >
              {(tenant?.name ?? slug).slice(0, 2).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <div className="truncate text-sm font-bold text-white">
              {tenant?.name ?? slug}
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-400">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  tenant?.status === "SUSPENDED"
                    ? "bg-rose-400"
                    : tenant?.status === "SOFT_FROZEN"
                      ? "bg-amber-400"
                      : "bg-emerald-400"
                }`}
              />
              <span className="truncate font-mono">{slug}</span>
            </div>
          </div>
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white lg:hidden"
          aria-label="Close navigation"
        >
          <IconClose size={18} />
        </button>
      </div>

      {/* Grouped Navigation */}
      <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-5">
        {navGroups.map((group) => (
          <div key={group.label}>
            <div className="mb-2 px-3 text-[10px] font-bold uppercase tracking-widest text-slate-500">
              {group.label}
            </div>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    className={`group flex items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-medium transition-all ${
                      active
                        ? "bg-indigo-600/95 text-white shadow-sm shadow-indigo-950/40"
                        : "text-slate-300 hover:bg-white/[0.06] hover:text-white"
                    }`}
                  >
                    <span
                      className={
                        active ? "text-white" : "text-slate-400 group-hover:text-indigo-300"
                      }
                    >
                      {item.icon}
                    </span>
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Sidebar Footer */}
      <div className="border-t border-white/10 p-3 space-y-1">
        <Link
          href="/security"
          className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-slate-300 transition hover:bg-white/[0.06] hover:text-white"
        >
          <IconShield size={15} className="text-slate-400" />
          Account &amp; MFA Security
        </Link>
        <Link
          href="/platform"
          className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-slate-300 transition hover:bg-white/[0.06] hover:text-white"
        >
          <IconDashboard size={15} className="text-slate-400" />
          Platform Console
        </Link>
        <button
          type="button"
          onClick={() => void handleSignOut()}
          className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-400 transition hover:bg-rose-500/10 hover:text-rose-300"
        >
          <IconLogout size={15} />
          Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#f8fafc] lg:pl-64">
      {/* Desktop Fixed Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 lg:block">{sidebarContent}</aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="fixed inset-y-0 left-0 w-72 max-w-[85vw] shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Top Application Header */}
      <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50 lg:hidden"
              aria-label="Open navigation"
            >
              <IconMenu size={18} />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2.5">
                <h1 className="truncate text-base font-bold tracking-tight text-slate-900">
                  {activeTitle}
                </h1>
                {tenant && (
                  <Badge
                    dot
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
              <p className="hidden truncate text-xs text-slate-500 sm:block">
                {tenant?.branding.tagline
                  ? `${tenant.branding.tagline} · `
                  : `${tenant?.name ?? slug} · `}
                {tenant?.currency ?? "NGN"} · {tenant?.timezone ?? "Africa/Lagos"}
              </p>
            </div>
          </div>

          <div className="relative flex items-center gap-2">
            <button
              type="button"
              onClick={() => setNotifOpen((o) => !o)}
              className="relative inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition hover:border-slate-300 hover:bg-slate-50"
            >
              <IconBell size={15} className="text-slate-500" />
              <span className="hidden sm:inline">Inbox</span>
              {feed && feed.unreadCount > 0 && (
                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-indigo-600 px-1.5 text-[10px] font-bold text-white">
                  {feed.unreadCount}
                </span>
              )}
            </button>

            <Link
              href="/login"
              className="hidden rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition hover:border-slate-300 hover:bg-slate-50 sm:inline-flex"
            >
              Switch Role
            </Link>

            {notifOpen && (
              <div className="absolute top-12 right-0 z-40 w-80 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl sm:w-96">
                <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/70 px-4 py-3">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-900">Notifications</span>
                    {feed && feed.unreadCount > 0 && (
                      <Badge tone="brand">{feed.unreadCount} new</Badge>
                    )}
                  </div>
                  {feed && feed.unreadCount > 0 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => void handleMarkAllRead()}
                      className="px-2 py-1 text-[11px]"
                    >
                      Mark all read
                    </Button>
                  )}
                </div>
                <div className="p-3">
                  {!feed || feed.items.length === 0 ? (
                    <p className="py-6 text-center text-xs text-slate-500">
                      You&apos;re all caught up — no notifications yet.
                    </p>
                  ) : (
                    <ul className="max-h-72 space-y-2 overflow-y-auto">
                      {feed.items.slice(0, 10).map((n) => (
                        <li
                          key={n.id}
                          className={`rounded-xl border px-3 py-2.5 text-xs transition ${
                            n.readAt
                              ? "border-slate-100 bg-white text-slate-600"
                              : "border-indigo-100 bg-indigo-50/50 text-slate-900"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-semibold">{n.title}</span>
                            {!n.readAt && (
                              <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-indigo-500" />
                            )}
                          </div>
                          <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                            {n.body}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Workspace */}
      <main className="mx-auto max-w-7xl px-4 py-7 sm:px-6 lg:px-8">{children}</main>
    </div>
  );
}
