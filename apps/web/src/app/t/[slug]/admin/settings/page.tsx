"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { ApiClientError } from "@edu/api-client";
import type { TenantView } from "@edu/types";
import { Alert, Button, Card, Input } from "@edu/ui";
import { createApiClient } from "@/lib/api";
import { TenantShell } from "@/components/TenantShell";

export default function TenantSettingsPage() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;

  const [tenant, setTenant] = useState<TenantView | null>(null);
  const [name, setName] = useState("");
  const [timezone, setTimezone] = useState("Africa/Lagos");
  const [supportEmail, setSupportEmail] = useState("");
  const [requireOfflineMakerChecker, setRequireOfflineMakerChecker] = useState(false);
  const [allowMinorSelfSignup, setAllowMinorSelfSignup] = useState(false);
  const [paystackSubaccountCode, setPaystackSubaccountCode] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [primaryColor, setPrimaryColor] = useState("#0f172a");
  const [accentColor, setAccentColor] = useState("#4f46e5");
  const [tagline, setTagline] = useState("");

  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    const client = createApiClient(slug);

    async function load() {
      try {
        const t = await client.getCurrentTenant(slug);
        if (!active) return;
        setTenant(t);
        setName(t.name);
        setTimezone(t.timezone);
        setSupportEmail(t.supportEmail ?? "");
        setRequireOfflineMakerChecker(t.requireOfflineMakerChecker);
        setAllowMinorSelfSignup(t.allowMinorSelfSignup);
        setPaystackSubaccountCode(t.paystackSubaccountCode ?? "");
        setLogoUrl(t.branding.logoUrl ?? "");
        setPrimaryColor(t.branding.primaryColor);
        setAccentColor(t.branding.accentColor);
        setTagline(t.branding.tagline ?? "");
      } catch (err) {
        if (!active) return;
        setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Failed to load tenant settings");
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [slug]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSavedMsg(null);
    setSaving(true);
    try {
      const client = createApiClient(slug);
      const updated = await client.updateCurrentTenant(
        {
          name,
          timezone,
          supportEmail: supportEmail.trim() ? supportEmail.trim() : null,
          requireOfflineMakerChecker,
          allowMinorSelfSignup,
          paystackSubaccountCode: paystackSubaccountCode.trim()
            ? paystackSubaccountCode.trim()
            : null,
          branding: {
            logoUrl: logoUrl.trim() ? logoUrl.trim() : null,
            primaryColor,
            accentColor,
            tagline: tagline.trim() ? tagline.trim() : null,
          },
        },
        slug,
      );
      setTenant(updated);
      setSavedMsg("Tenant settings and branding saved.");
    } catch (err) {
      setError(err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Unable to save settings");
    } finally {
      setSaving(false);
    }
  }

  return (
    <TenantShell slug={slug} tenant={tenant}>
      <div className="space-y-6">
        {error && <Alert tone="danger">{error}</Alert>}
        {savedMsg && <Alert tone="success">{savedMsg}</Alert>}

        <form onSubmit={handleSave} className="grid gap-6 md:grid-cols-2">
          <Card title="Institution Profile & Policies" description="Core workspace identity and operational rules.">
            <div className="space-y-4">
              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700" htmlFor="t-name">
                  Institution Name
                </label>
                <Input id="t-name" value={name} onChange={(e) => setName(e.target.value)} required />
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700" htmlFor="t-tz">
                  Timezone
                </label>
                <Input id="t-tz" value={timezone} onChange={(e) => setTimezone(e.target.value)} required />
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700" htmlFor="t-email">
                  Support Email
                </label>
                <Input
                  id="t-email"
                  type="email"
                  value={supportEmail}
                  onChange={(e) => setSupportEmail(e.target.value)}
                  placeholder="support@school.ng"
                />
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700" htmlFor="t-subacct">
                  Paystack Subaccount Code
                </label>
                <Input
                  id="t-subacct"
                  value={paystackSubaccountCode}
                  onChange={(e) => setPaystackSubaccountCode(e.target.value)}
                  placeholder="ACCT_xxxxxxxxxxxx"
                />
              </div>

              <label className="flex items-start gap-2.5 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={requireOfflineMakerChecker}
                  onChange={(e) => setRequireOfflineMakerChecker(e.target.checked)}
                  className="mt-1 rounded border-slate-300"
                />
                <span>
                  <span className="font-medium">Require offline payment maker-checker</span>
                  <span className="block text-xs text-slate-500">
                    Require two-step verification before approving offline bank transfer receipts.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={allowMinorSelfSignup}
                  onChange={(e) => setAllowMinorSelfSignup(e.target.checked)}
                  className="mt-1 rounded border-slate-300"
                />
                <span>
                  <span className="font-medium">Allow minor self-signup (with guardian consent)</span>
                  <span className="block text-xs text-slate-500">
                    Under-13 learners still require verified guardian consent tokens.
                  </span>
                </span>
              </label>
            </div>
          </Card>

          <Card title="Branding" description="Customize header colors, logo, and tagline for your learners.">
            <div className="space-y-4">
              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700" htmlFor="t-tagline">
                  Tagline
                </label>
                <Input
                  id="t-tagline"
                  value={tagline}
                  onChange={(e) => setTagline(e.target.value)}
                  placeholder="Excellence in STEM & Exam Prep"
                />
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700" htmlFor="t-logo">
                  Logo URL
                </label>
                <Input
                  id="t-logo"
                  type="url"
                  value={logoUrl}
                  onChange={(e) => setLogoUrl(e.target.value)}
                  placeholder="https://cdn.example.com/logo.png"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="mb-1 block text-sm font-medium text-slate-700" htmlFor="t-primary">
                    Primary Color
                  </label>
                  <Input
                    id="t-primary"
                    value={primaryColor}
                    onChange={(e) => setPrimaryColor(e.target.value)}
                    pattern="^#[0-9a-fA-F]{6}$"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium text-slate-700" htmlFor="t-accent">
                    Accent Color
                  </label>
                  <Input
                    id="t-accent"
                    value={accentColor}
                    onChange={(e) => setAccentColor(e.target.value)}
                    pattern="^#[0-9a-fA-F]{6}$"
                  />
                </div>
              </div>

              <div className="pt-2">
                <Button type="submit" disabled={saving || tenant?.status === "SOFT_FROZEN"}>
                  {saving ? "Saving..." : "Save Settings"}
                </Button>
              </div>
            </div>
          </Card>
        </form>
      </div>
    </TenantShell>
  );
}
