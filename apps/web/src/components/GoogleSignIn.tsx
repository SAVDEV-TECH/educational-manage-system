"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ApiClientError } from "@edu/api-client";
import { Alert, Button, Input } from "@edu/ui";
import { createApiClient } from "@/lib/api";

interface GoogleCredentialResponse {
  credential?: string;
  select_by?: string;
}

interface GoogleIdApi {
  initialize: (config: {
    client_id: string;
    callback: (response: GoogleCredentialResponse) => void;
    auto_select?: boolean;
    cancel_on_tap_outside?: boolean;
    context?: "signin" | "signup" | "use";
    itp_support?: boolean;
    use_fedcm_for_prompt?: boolean;
  }) => void;
  renderButton: (
    parent: HTMLElement,
    options: {
      type?: "standard" | "icon";
      theme?: "outline" | "filled_blue" | "filled_black";
      size?: "large" | "medium" | "small";
      text?: "signin_with" | "signup_with" | "continue_with" | "signin";
      shape?: "rectangular" | "pill" | "circle" | "square";
      logo_alignment?: "left" | "center";
      width?: number;
    },
  ) => void;
  prompt: () => void;
  cancel: () => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: GoogleIdApi;
      };
    };
  }
}

let gsiScriptPromise: Promise<void> | null = null;
let cachedClientIdPromise: Promise<string | null> | null = null;

function loadGoogleGsiScript(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.google?.accounts?.id) return Promise.resolve();
  if (gsiScriptPromise) return gsiScriptPromise;

  gsiScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]',
    );
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("Failed to load Google Identity")), {
        once: true,
      });
      return;
    }

    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Failed to load Google Identity Services"));
    document.head.appendChild(script);
  });

  return gsiScriptPromise;
}

async function resolveGoogleClientId(): Promise<string | null> {
  const inlineEnv = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID?.trim();
  if (inlineEnv && !inlineEnv.includes("placeholder")) {
    return inlineEnv;
  }

  if (!cachedClientIdPromise) {
    cachedClientIdPromise = createApiClient()
      .getAuthProviders()
      .then((res) => (res.google.enabled ? res.google.clientId : null))
      .catch(() => null);
  }
  return cachedClientIdPromise;
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

export interface GoogleSignInProps {
  mode?: "signin" | "signup";
  enableOneTap?: boolean;
  oneTapOnly?: boolean;
  nextPath?: string | null;
  inviteToken?: string | null;
  onError?: (message: string) => void;
}

export function GoogleSignIn({
  mode = "signin",
  enableOneTap = true,
  oneTapOnly = false,
  nextPath,
  inviteToken,
  onError,
}: GoogleSignInProps) {
  const router = useRouter();
  const buttonHostRef = useRef<HTMLDivElement | null>(null);

  const [clientId, setClientId] = useState<string | null | undefined>(undefined);
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [setupHintOpen, setSetupHintOpen] = useState(false);

  // If the Google-linked user has TOTP MFA enabled, complete with a 6-digit code
  const [pendingIdToken, setPendingIdToken] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState("");

  const completeGoogleSignIn = useCallback(
    async (idToken: string, mfaCode?: string) => {
      setLocalError(null);
      setSubmitting(true);
      try {
        const client = createApiClient();
        const result = await client.loginWithGoogle({
          idToken,
          ...(mfaCode ? { totpCode: mfaCode } : {}),
        });

        setPendingIdToken(null);
        setTotpCode("");

        if (inviteToken) {
          try {
            await client.acceptInvitation({ token: inviteToken });
            const me = await client.me();
            const first = me.user.memberships[0];
            router.push(first ? `/t/${first.tenantSlug}/dashboard` : "/security");
            return;
          } catch {
            // Fall through to normal redirect if invite already accepted or belongs to another email
          }
        }

        if (nextPath && nextPath.startsWith("/") && !nextPath.startsWith("//")) {
          router.push(nextPath);
          return;
        }

        const firstTenant = result.user.memberships[0];
        if (firstTenant) {
          router.push(`/t/${firstTenant.tenantSlug}/dashboard`);
        } else if (result.user.platformRoles.length > 0) {
          router.push("/platform");
        } else {
          router.push("/security");
        }
      } catch (err) {
        if (err instanceof ApiClientError && err.code === "MFA_REQUIRED") {
          setPendingIdToken(idToken);
          setLocalError("Enter your 6-digit authenticator code to finish Google sign-in.");
          return;
        }
        const msg =
          err instanceof ApiClientError
            ? err.message
            : "Google Sign-In failed. Please try again.";
        setLocalError(msg);
        onError?.(msg);
      } finally {
        setSubmitting(false);
      }
    },
    [inviteToken, nextPath, onError, router],
  );

  useEffect(() => {
    let cancelled = false;

    async function init() {
      const resolvedId = await resolveGoogleClientId();
      if (cancelled) return;
      setClientId(resolvedId);

      if (!resolvedId) return;

      // In oneTapOnly mode (landing/platform), never prompt if user is already signed in
      if (oneTapOnly) {
        try {
          await createApiClient().me();
          return;
        } catch {
          // Not signed in — proceed with Google One Tap
        }
      }

      try {
        await loadGoogleGsiScript();
        if (cancelled) return;

        const googleId = window.google?.accounts?.id;
        if (!googleId) return;

        googleId.initialize({
          client_id: resolvedId,
          callback: (response) => {
            if (response.credential) {
              void completeGoogleSignIn(response.credential);
            }
          },
          auto_select: false,
          cancel_on_tap_outside: true,
          context: mode === "signup" ? "signup" : "signin",
          itp_support: true,
          use_fedcm_for_prompt: true,
        });

        if (!oneTapOnly && buttonHostRef.current) {
          buttonHostRef.current.innerHTML = "";
          const width = Math.min(400, Math.max(240, buttonHostRef.current.offsetWidth || 360));
          googleId.renderButton(buttonHostRef.current, {
            type: "standard",
            theme: "outline",
            size: "large",
            text: mode === "signup" ? "signup_with" : "signin_with",
            shape: "rectangular",
            logo_alignment: "center",
            width,
          });
        }

        if (enableOneTap) {
          googleId.prompt();
        }
      } catch {
        // Ignore script load issues (e.g., offline or strict ad-blocker)
      }
    }

    void init();

    return () => {
      cancelled = true;
      try {
        window.google?.accounts?.id?.cancel();
      } catch {
        // Ignore
      }
    };
  }, [completeGoogleSignIn, enableOneTap, mode, oneTapOnly]);

  if (oneTapOnly) {
    if (!pendingIdToken) return null;
    return (
      <div className="fixed right-5 bottom-5 z-50 w-80 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl">
        <p className="text-xs font-bold text-slate-900">Complete Google Sign-In (MFA)</p>
        <p className="mt-1 text-[11px] text-slate-500">
          Enter the 6-digit code from your authenticator app.
        </p>
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (pendingIdToken) void completeGoogleSignIn(pendingIdToken, totpCode.trim());
          }}
        >
          <Input
            required
            maxLength={6}
            inputMode="numeric"
            value={totpCode}
            onChange={(e) => setTotpCode(e.target.value)}
            placeholder="123456"
            className="font-mono tracking-widest"
          />
          <Button type="submit" size="sm" disabled={submitting}>
            Verify
          </Button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {clientId ? (
        <div className="space-y-1.5">
          <div
            ref={buttonHostRef}
            className={`flex min-h-[44px] w-full items-center justify-center ${
              submitting ? "pointer-events-none opacity-60" : ""
            }`}
          />
          {enableOneTap && (
            <p className="text-center text-[11px] text-slate-400">
              Google One Tap is active for instant sign-in
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <button
            type="button"
            disabled={clientId === undefined}
            onClick={() => setSetupHintOpen((open) => !open)}
            className="flex w-full cursor-pointer items-center justify-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-2xs transition hover:border-slate-300 hover:bg-slate-50 disabled:opacity-60"
          >
            <GoogleMark />
            <span>{mode === "signup" ? "Sign up with Google" : "Sign in with Google"}</span>
          </button>
          {setupHintOpen && (
            <Alert tone="info" className="text-xs">
              Google Sign-In &amp; One Tap are wired and ready. Add your OAuth{" "}
              <code className="font-mono font-semibold">GOOGLE_CLIENT_ID</code> in Vercel Project
              Settings → Environment Variables (with this domain added to Authorized JavaScript
              Origins in Google Cloud Console) to activate live Google sign-in.
            </Alert>
          )}
        </div>
      )}

      {pendingIdToken && (
        <form
          className="space-y-2.5 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5"
          onSubmit={(e) => {
            e.preventDefault();
            void completeGoogleSignIn(pendingIdToken, totpCode.trim());
          }}
        >
          <p className="text-xs font-semibold text-indigo-950">
            Two-Factor Authentication required for this Google account
          </p>
          <div className="flex gap-2">
            <Input
              required
              maxLength={6}
              inputMode="numeric"
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value)}
              placeholder="6-digit code"
              className="font-mono tracking-widest"
            />
            <Button type="submit" size="sm" disabled={submitting}>
              {submitting ? "Verifying..." : "Verify"}
            </Button>
          </div>
        </form>
      )}

      {localError && !pendingIdToken && <Alert tone="danger">{localError}</Alert>}
    </div>
  );
}
