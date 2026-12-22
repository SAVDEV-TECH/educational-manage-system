"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { ApiClientError } from "@edu/api-client";
import {
  OFFLINE_PAYMENT_METHODS,
  PACKAGE_ACCESS_MODES,
  type CourseEnrolmentView,
  type CourseView,
  type EntitlementView,
  type LearningPackageView,
  type OfflinePaymentMethod,
  type PackageAccessMode,
  type PaystackCheckoutView,
  type TenantView,
} from "@edu/types";
import { Alert, Badge, Button, Card, EmptyState, Input, Select, Textarea } from "@edu/ui";
import { createApiClient } from "@/lib/api";
import { TenantShell } from "@/components/TenantShell";

function formatNgn(kobo: number): string {
  return `₦${(kobo / 100).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export default function TenantPackagesPage() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;

  const [tenant, setTenant] = useState<TenantView | null>(null);
  const [packages, setPackages] = useState<LearningPackageView[]>([]);
  const [courses, setCourses] = useState<CourseView[]>([]);
  const [entitlements, setEntitlements] = useState<EntitlementView[]>([]);
  const [enrolments, setEnrolments] = useState<CourseEnrolmentView[]>([]);
  const [checkoutInfo, setCheckoutInfo] = useState<PaystackCheckoutView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create package form
  const [pkgName, setPkgName] = useState("");
  const [pkgSlug, setPkgSlug] = useState("");
  const [pkgPriceNgn, setPkgPriceNgn] = useState("15000");
  const [accessMode, setAccessMode] = useState<PackageAccessMode>("ROLLING_DAYS");
  const [durationDays, setDurationDays] = useState("30");
  const [cohortStart, setCohortStart] = useState("");
  const [cohortEnd, setCohortEnd] = useState("");
  const [pkgDesc, setPkgDesc] = useState("");
  const [selectedCourseIds, setSelectedCourseIds] = useState<string[]>([]);

  // Offline submission state
  const [offlinePkgId, setOfflinePkgId] = useState<string | null>(null);
  const [offlineMethod, setOfflineMethod] = useState<OfflinePaymentMethod>("OFFLINE_BANK_TRANSFER");
  const [offlineRef, setOfflineRef] = useState("");
  const [offlineReceiptFile, setOfflineReceiptFile] = useState("");
  const [offlineNotes, setOfflineNotes] = useState("");

  const loadAll = useCallback(async () => {
    const client = createApiClient(slug);
    try {
      const [t, pkgList, myEnts, myEnrs] = await Promise.all([
        client.getCurrentTenant(slug),
        client.listPackages(slug),
        client.listMyEntitlements(slug),
        client.listMyEnrolments(slug),
      ]);
      setTenant(t);
      setPackages(pkgList);
      setEntitlements(myEnts);
      setEnrolments(myEnrs);

      try {
        const courseList = await client.listCourses(slug);
        setCourses(courseList);
      } catch {
        // Learner may not have admin course-list permission
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Failed to load packages",
      );
    }
  }, [slug]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Verify Paystack callback automatically when redirected back with ?reference=... or ?trxref=...
  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    const ref = sp.get("reference") ?? sp.get("trxref");
    if (!ref) return;

    let cancelled = false;
    createApiClient(slug)
      .verifyPaystackPayment(ref, slug)
      .then((res) => {
        if (cancelled) return;
        if (res.verified) {
          setNotice(
            `Paystack payment ${ref} verified! Your course access is now active.`,
          );
          void loadAll();
        } else {
          setError(`Payment ${ref} status is ${res.gatewayStatus ?? "pending"}.`);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err instanceof ApiClientError
            ? `${err.code}: ${err.message}`
            : "Could not verify Paystack callback reference.",
        );
      });

    return () => {
      cancelled = true;
    };
  }, [slug, loadAll]);

  async function handleCreatePackage(e: React.FormEvent) {
    e.preventDefault();
    if (selectedCourseIds.length === 0) {
      setError("Select at least one course to include in the package.");
      return;
    }
    setError(null);
    setNotice(null);
    try {
      const priceKobo = Math.round(Number(pkgPriceNgn) * 100);
      await createApiClient(slug).createPackage(
        {
          name: pkgName,
          slug: pkgSlug || slugify(pkgName),
          description: pkgDesc.trim() ? pkgDesc.trim() : null,
          priceKobo,
          currency: "NGN",
          accessMode,
          ...(accessMode === "ROLLING_DAYS"
            ? { durationDays: Number(durationDays) }
            : {
                cohortStartAt: new Date(cohortStart).toISOString(),
                cohortEndAt: new Date(cohortEnd).toISOString(),
              }),
          courseIds: selectedCourseIds,
          isActive: true,
        },
        slug,
      );
      setNotice(`Package "${pkgName}" created.`);
      setPkgName("");
      setPkgSlug("");
      setPkgDesc("");
      setSelectedCourseIds([]);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Failed to create package");
    }
  }

  async function handlePaystackCheckout(packageId: string) {
    setError(null);
    setNotice(null);
    setCheckoutInfo(null);
    try {
      const res = await createApiClient(slug).initiatePaystackCheckout({ packageId }, slug);
      setCheckoutInfo(res);
      setNotice(`Paystack checkout created (ref: ${res.reference}).`);
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Checkout failed");
    }
  }

  async function handleOfflineSubmit(e: React.FormEvent, packageId: string) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const client = createApiClient(slug);
      let receiptStorageKey: string | null = null;
      if (offlineReceiptFile.trim()) {
        const intent = await client.createReceiptUploadIntent(
          {
            fileName: offlineReceiptFile.trim(),
            mimeType: "application/pdf",
            sizeBytes: 128_000,
          },
          slug,
        );
        receiptStorageKey = intent.storageKey;
      }
      const payment = await client.submitOfflinePayment(
        {
          packageId,
          method: offlineMethod,
          externalReference: offlineRef,
          receiptStorageKey,
          notes: offlineNotes.trim() ? offlineNotes.trim() : null,
        },
        slug,
      );
      setNotice(
        `Offline payment submitted (${payment.reference}). Pending finance approval.`,
      );
      setOfflinePkgId(null);
      setOfflineRef("");
      setOfflineReceiptFile("");
      setOfflineNotes("");
    } catch (err) {
      setError(
        err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Offline submission failed",
      );
    }
  }

  return (
    <TenantShell slug={slug} tenant={tenant}>
      <div className="space-y-6">
        {error && <Alert tone="danger">{error}</Alert>}
        {notice && <Alert tone="success">{notice}</Alert>}
        {checkoutInfo && (
          <Alert tone="info">
            Paystack Reference: <code className="font-mono font-semibold">{checkoutInfo.reference}</code>{" "}
            · Amount: {formatNgn(checkoutInfo.payment.amountKobo)} (Platform fee:{" "}
            {formatNgn(checkoutInfo.split.platformFeeKobo)} · Net:{" "}
            {formatNgn(checkoutInfo.split.institutionNetKobo)}
            {checkoutInfo.split.subaccountCode ? ` → ${checkoutInfo.split.subaccountCode}` : ""})
          </Alert>
        )}

        {courses.length > 0 && (
          <Card
            title="Create Learning Package (NGN)"
            description="Bundle one or more courses with rolling days or fixed cohort dates."
          >
            <form onSubmit={handleCreatePackage} className="space-y-3">
              <div className="grid gap-3 md:grid-cols-4">
                <Input
                  required
                  placeholder="Package name (e.g. WAEC Full Bundle)"
                  value={pkgName}
                  onChange={(e) => {
                    const next = e.target.value;
                    setPkgName(next);
                    if (!pkgSlug || pkgSlug === slugify(pkgName)) {
                      setPkgSlug(slugify(next));
                    }
                  }}
                />
                <Input
                  required
                  placeholder="slug"
                  value={pkgSlug}
                  onChange={(e) => setPkgSlug(e.target.value)}
                />
                <Input
                  required
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="Price in NGN (e.g. 15000)"
                  value={pkgPriceNgn}
                  onChange={(e) => setPkgPriceNgn(e.target.value)}
                />
                <Select
                  value={accessMode}
                  onChange={(e) => setAccessMode(e.target.value as PackageAccessMode)}
                >
                  {PACKAGE_ACCESS_MODES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </Select>
              </div>

              {accessMode === "ROLLING_DAYS" ? (
                <div className="max-w-xs">
                  <Input
                    type="number"
                    min={1}
                    max={3650}
                    required
                    placeholder="Duration in days (e.g. 30)"
                    value={durationDays}
                    onChange={(e) => setDurationDays(e.target.value)}
                  />
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input
                    type="datetime-local"
                    required
                    value={cohortStart}
                    onChange={(e) => setCohortStart(e.target.value)}
                  />
                  <Input
                    type="datetime-local"
                    required
                    value={cohortEnd}
                    onChange={(e) => setCohortEnd(e.target.value)}
                  />
                </div>
              )}

              <div>
                <p className="mb-1.5 text-xs font-medium text-slate-600">Included Courses</p>
                <div className="flex flex-wrap gap-3">
                  {courses.map((c) => {
                    const checked = selectedCourseIds.includes(c.id);
                    return (
                      <label key={c.id} className="flex items-center gap-1.5 text-xs text-slate-700">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedCourseIds((prev) =>
                              checked ? prev.filter((id) => id !== c.id) : [...prev, c.id],
                            )
                          }
                        />
                        {c.title}
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-col gap-3 md:flex-row">
                <Textarea
                  rows={2}
                  placeholder="Package description..."
                  value={pkgDesc}
                  onChange={(e) => setPkgDesc(e.target.value)}
                  className="flex-1"
                />
                <div className="flex items-end">
                  <Button type="submit" disabled={tenant?.status === "SOFT_FROZEN"}>
                    Create Package
                  </Button>
                </div>
              </div>
            </form>
          </Card>
        )}

        <Card title="Available Learning Packages" description="Pay via Paystack or submit an offline transfer receipt.">
          {packages.length === 0 ? (
            <EmptyState title="No learning packages available yet" />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {packages.map((pkg) => (
                <div key={pkg.id} className="rounded-xl border border-slate-200 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="font-semibold text-slate-900">{pkg.name}</h4>
                      <p className="text-lg font-bold text-slate-900">{formatNgn(pkg.priceKobo)}</p>
                    </div>
                    <Badge tone={pkg.isActive ? "success" : "neutral"}>
                      {pkg.accessMode === "ROLLING_DAYS"
                        ? `${pkg.durationDays ?? 30} days`
                        : "Fixed Cohort"}
                    </Badge>
                  </div>
                  {pkg.description && (
                    <p className="mt-2 text-sm text-slate-600">{pkg.description}</p>
                  )}
                  <div className="mt-3 flex flex-wrap gap-1">
                    {pkg.courses.map((c) => (
                      <Badge key={c.id} tone="brand">
                        {c.title}
                      </Badge>
                    ))}
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                    <Button
                      type="button"
                      onClick={() => void handlePaystackCheckout(pkg.id)}
                      disabled={tenant?.status === "SOFT_FROZEN"}
                      className="px-3 py-1.5 text-xs"
                    >
                      Pay with Paystack
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => setOfflinePkgId(offlinePkgId === pkg.id ? null : pkg.id)}
                      disabled={tenant?.status === "SOFT_FROZEN"}
                      className="px-3 py-1.5 text-xs"
                    >
                      Submit Offline Payment
                    </Button>
                  </div>

                  {offlinePkgId === pkg.id && (
                    <form
                      onSubmit={(e) => void handleOfflineSubmit(e, pkg.id)}
                      className="mt-3 space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3"
                    >
                      <div className="grid gap-2 sm:grid-cols-2">
                        <Select
                          value={offlineMethod}
                          onChange={(e) => setOfflineMethod(e.target.value as OfflinePaymentMethod)}
                        >
                          {OFFLINE_PAYMENT_METHODS.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </Select>
                        <Input
                          required
                          placeholder="Bank / Teller Reference"
                          value={offlineRef}
                          onChange={(e) => setOfflineRef(e.target.value)}
                        />
                      </div>
                      <Input
                        placeholder="Receipt filename (e.g. transfer-receipt.pdf)"
                        value={offlineReceiptFile}
                        onChange={(e) => setOfflineReceiptFile(e.target.value)}
                      />
                      <Input
                        placeholder="Notes (optional)"
                        value={offlineNotes}
                        onChange={(e) => setOfflineNotes(e.target.value)}
                      />
                      <Button type="submit" className="px-3 py-1.5 text-xs">
                        Submit for Approval
                      </Button>
                    </form>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>

        <div className="grid gap-6 md:grid-cols-2">
          <Card title="My Entitlements" description="Authoritative package access windows.">
            {entitlements.length === 0 ? (
              <p className="text-sm text-slate-500">No entitlements yet.</p>
            ) : (
              <ul className="space-y-2">
                {entitlements.map((e) => (
                  <li
                    key={e.id}
                    className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-sm"
                  >
                    <div>
                      <div className="font-medium text-slate-900">{e.packageName}</div>
                      <div className="text-xs text-slate-500">
                        Expires: {new Date(e.expiresAt).toLocaleString()}
                      </div>
                    </div>
                    <Badge
                      tone={
                        e.status === "ACTIVE"
                          ? "success"
                          : e.status === "EXPIRED"
                            ? "warning"
                            : "danger"
                      }
                    >
                      {e.status}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="My Course Enrolments" description="Courses unlocked by your active packages.">
            {enrolments.length === 0 ? (
              <p className="text-sm text-slate-500">No course enrolments yet.</p>
            ) : (
              <ul className="space-y-2">
                {enrolments.map((enr) => (
                  <li
                    key={enr.id}
                    className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-sm"
                  >
                    <div>
                      <div className="font-medium text-slate-900">{enr.courseTitle}</div>
                      <div className="text-xs text-slate-500">
                        Until {new Date(enr.expiresAt).toLocaleDateString()}
                      </div>
                    </div>
                    <Badge tone={enr.status === "ACTIVE" ? "success" : "danger"}>
                      {enr.status}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </TenantShell>
  );
}
