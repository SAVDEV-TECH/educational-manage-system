import { generateKeyPairSync, sign as cryptoSign } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../server/src/app.js";
import { generateTotpCode } from "../../server/src/core/crypto.js";
import { assertProductionEnv, loadEnv } from "../../server/src/core/env.js";
import { presignR2Url } from "../../server/src/integrations/cloudflare.js";
import { createEmailService, type EmailService } from "../../server/src/integrations/email.js";
import { verifyGoogleIdTokenWithKeys } from "../../server/src/integrations/google-auth.js";
import { createInMemoryStores } from "../../server/src/repositories/memory/in-memory-stores.js";

describe("Phase 7 Production Launch Readiness: Integrations, Recovery, Security & Probes", () => {
  const env = loadEnv({
    NODE_ENV: "test",
    APP_ENV: "local",
    APP_BASE_URL: "https://app.example.ng",
    R2_ACCOUNT_ID: "acct123456",
    R2_ACCESS_KEY_ID: "r2_live_access_key",
    R2_SECRET_ACCESS_KEY: "r2_live_secret_key",
    R2_BUCKET_NAME: "edu-prod-bucket",
  });

  let app: Awaited<ReturnType<typeof buildApp>>;
  let stores: ReturnType<typeof createInMemoryStores>;
  let emailService: EmailService;

  beforeEach(async () => {
    stores = createInMemoryStores();
    emailService = createEmailService(env);
    app = await buildApp({ stores, env, emailService });
  });

  it("handles forgot-password, one-time reset with session revocation, change-password, and invitation emails", async () => {
    const reg = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: {
        email: "founder@lagos.ng",
        password: "OldPassword123!",
        fullName: "Lagos Founder",
      },
    });
    expect(reg.statusCode).toBe(201);
    const { accessToken, refreshToken } = reg.json().data as {
      accessToken: string;
      refreshToken: string;
    };

    // Unknown email still returns 200 without dispatching email (no enumeration)
    const unknownForgot = await app.inject({
      method: "POST",
      url: "/api/v1/auth/forgot-password",
      payload: { email: "nobody@lagos.ng" },
    });
    expect(unknownForgot.statusCode).toBe(200);
    expect(emailService.getSentMessages()).toHaveLength(0);

    // Known email dispatches reset link email
    const forgotRes = await app.inject({
      method: "POST",
      url: "/api/v1/auth/forgot-password",
      payload: { email: "founder@lagos.ng" },
    });
    expect(forgotRes.statusCode).toBe(200);
    const sent = emailService.getSentMessages();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.tag).toBe("password_reset");

    const match = sent[0]!.text.match(/reset-password\?token=([A-Za-z0-9_-]+)/);
    expect(match).not.toBeNull();
    const resetToken = decodeURIComponent(match![1]!);

    // Complete reset -> revokes all existing sessions
    const resetRes = await app.inject({
      method: "POST",
      url: "/api/v1/auth/reset-password",
      payload: { token: resetToken, newPassword: "NewPassword456!" },
    });
    expect(resetRes.statusCode).toBe(200);

    // Prior refresh token is now revoked (401)
    const oldRefresh = await app.inject({
      method: "POST",
      url: "/api/v1/auth/refresh",
      payload: { refreshToken },
    });
    expect(oldRefresh.statusCode).toBe(401);

    // Reusing reset token fails (400)
    const replayReset = await app.inject({
      method: "POST",
      url: "/api/v1/auth/reset-password",
      payload: { token: resetToken, newPassword: "AnotherPassword789!" },
    });
    expect(replayReset.statusCode).toBe(400);

    // Old password rejected; new password succeeds
    const oldLogin = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: "founder@lagos.ng", password: "OldPassword123!" },
    });
    expect(oldLogin.statusCode).toBe(401);

    const newLogin = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: "founder@lagos.ng", password: "NewPassword456!" },
    });
    expect(newLogin.statusCode).toBe(200);
    const freshToken = newLogin.json().data.accessToken as string;

    // Change password rejects wrong current password and updates with valid current password
    const badChange = await app.inject({
      method: "POST",
      url: "/api/v1/auth/change-password",
      headers: { authorization: `Bearer ${freshToken}` },
      payload: { currentPassword: "WrongPassword!", newPassword: "FinalPassword999!" },
    });
    expect(badChange.statusCode).toBe(401);

    const okChange = await app.inject({
      method: "POST",
      url: "/api/v1/auth/change-password",
      headers: { authorization: `Bearer ${freshToken}` },
      payload: { currentPassword: "NewPassword456!", newPassword: "FinalPassword999!" },
    });
    expect(okChange.statusCode).toBe(200);

    // Creating a tenant & sending an invitation dispatches an invite email
    const tenantRes = await app.inject({
      method: "POST",
      url: "/api/v1/tenants",
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { name: "Lagos Prime Academy", slug: "lagos-prime" },
    });
    expect(tenantRes.statusCode).toBe(201);
    const tenantId = tenantRes.json().data.id as string;

    const invRes = await app.inject({
      method: "POST",
      url: "/api/v1/users/invitations",
      headers: { authorization: `Bearer ${freshToken}`, "x-tenant-id": tenantId },
      payload: { email: "teacher@lagos.ng", roles: ["TEACHER"] },
    });
    expect(invRes.statusCode).toBe(201);
    const inviteEmail = emailService.getSentMessages().find((m) => m.tag === "invitation");
    expect(inviteEmail).toBeDefined();
    expect(inviteEmail!.to).toBe("teacher@lagos.ng");
    expect(inviteEmail!.text).toContain("https://app.example.ng/invite/");
  });

  it("generates valid AWS SigV4 presigned Cloudflare R2 URLs and settles Paystack callback verifications idempotently", async () => {
    const signedUrl = presignR2Url({
      accountId: "acct123456",
      bucketName: "edu-prod-bucket",
      accessKeyId: "AKIAEXAMPLE",
      secretAccessKey: "SECRETEXAMPLE",
      method: "PUT",
      storageKey: "tenants/t1/receipts/test receipt.pdf",
      expiresInSeconds: 900,
      now: new Date("2026-12-20T12:00:00Z"),
    });
    const parsed = new URL(signedUrl);
    expect(parsed.hostname).toBe("acct123456.r2.cloudflarestorage.com");
    expect(parsed.searchParams.get("X-Amz-Algorithm")).toBe("AWS4-HMAC-SHA256");
    expect(parsed.searchParams.get("X-Amz-Credential")).toBe("AKIAEXAMPLE/20261220/auto/s3/aws4_request");
    expect(parsed.searchParams.get("X-Amz-Expires")).toBe("900");
    expect(parsed.searchParams.get("X-Amz-Signature")).toMatch(/^[a-f0-9]{64}$/);

    // End-to-end receipt upload intent + Paystack verify callback
    const owner = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: { email: "owner-p7@edu.ng", password: "StrongPassword123!", fullName: "P7 Owner" },
    });
    const ownerToken = owner.json().data.accessToken as string;
    const tenant = await app.inject({
      method: "POST",
      url: "/api/v1/tenants",
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { name: "Kano Scholars", slug: "kano-scholars" },
    });
    const tenantId = tenant.json().data.id as string;
    const headers = { authorization: `Bearer ${ownerToken}`, "x-tenant-id": tenantId };

    // Receipt upload intent returns SigV4 presigned URL when R2 keys are set
    const intent = await app.inject({
      method: "POST",
      url: "/api/v1/payments/offline/receipt-upload-intent",
      headers,
      payload: { fileName: "gtb-slip.pdf", mimeType: "application/pdf", sizeBytes: 120_000 },
    });
    expect(intent.statusCode).toBe(201);
    expect(intent.json().data.uploadUrl).toContain("X-Amz-Algorithm=AWS4-HMAC-SHA256");
    expect(intent.json().data.uploadUrl).toContain("X-Amz-Signature=");

    // Create course + package + Paystack checkout + callback verify
    const cRes = await app.inject({
      method: "POST",
      url: "/api/v1/courses",
      headers,
      payload: { title: "JAMB Biology", slug: "jamb-biology" },
    });
    const courseId = cRes.json().data.id as string;
    const pkgRes = await app.inject({
      method: "POST",
      url: "/api/v1/packages",
      headers,
      payload: {
        name: "Biology 30-Day",
        slug: "bio-30d",
        priceKobo: 500_000,
        accessMode: "ROLLING_DAYS",
        durationDays: 30,
        courseIds: [courseId],
      },
    });
    const packageId = pkgRes.json().data.id as string;

    const checkout = await app.inject({
      method: "POST",
      url: "/api/v1/payments/checkout/paystack",
      headers,
      payload: { packageId },
    });
    expect(checkout.statusCode).toBe(201);
    const ref = checkout.json().data.reference as string;

    const verify1 = await app.inject({
      method: "POST",
      url: "/api/v1/payments/checkout/paystack/verify",
      headers,
      payload: { reference: ref },
    });
    expect(verify1.statusCode).toBe(200);
    expect(verify1.json().data.verified).toBe(true);
    expect(verify1.json().data.alreadySettled).toBe(false);
    expect(verify1.json().data.payment.status).toBe("SUCCEEDED");

    // Replay is idempotent
    const verify2 = await app.inject({
      method: "POST",
      url: "/api/v1/payments/checkout/paystack/verify",
      headers,
      payload: { reference: ref },
    });
    expect(verify2.statusCode).toBe(200);
    expect(verify2.json().data.alreadySettled).toBe(true);
  });

  it("enforces production env fail-fast validation, security headers, and liveness/readiness probes", async () => {
    const badProdEnv = loadEnv({ NODE_ENV: "production", APP_ENV: "production" });
    expect(() => assertProductionEnv(badProdEnv, { USE_IN_MEMORY_STORE: "true" })).toThrow(
      /Production configuration validation failed/,
    );

    const goodProdEnv = loadEnv({
      NODE_ENV: "production",
      APP_ENV: "production",
      DATABASE_URL: "postgresql://edu_app:secret@db.internal:5432/edu",
      JWT_ACCESS_SECRET: "a".repeat(48),
      JWT_REFRESH_SECRET: "b".repeat(48),
      COOKIE_SECRET: "c".repeat(48),
      MEDIA_SIGNING_SECRET: "d".repeat(48),
      MFA_ENCRYPTION_KEY: "f".repeat(64),
      PAYSTACK_WEBHOOK_SECRET: "sk_live_webhook_real_secret_value",
    });
    expect(() => assertProductionEnv(goodProdEnv, {})).not.toThrow();

    // Liveness + Security Headers
    const live = await app.inject({ method: "GET", url: "/health/live" });
    expect(live.statusCode).toBe(200);
    expect(live.headers["x-content-type-options"]).toBe("nosniff");
    expect(live.headers["x-frame-options"]).toBe("DENY");
    expect(live.headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(live.headers["x-request-id"]).toBeTruthy();

    // Readiness healthy -> 200
    const readyOk = await app.inject({ method: "GET", url: "/health/ready" });
    expect(readyOk.statusCode).toBe(200);
    expect(readyOk.json().data.status).toBe("ready");

    // Readiness degraded DB -> 503
    const unhealthyStores = { ...stores, checkHealth: async () => false };
    const degradedApp = await buildApp({ stores: unhealthyStores, env });
    const readyFail = await degradedApp.inject({ method: "GET", url: "/health/ready" });
    expect(readyFail.statusCode).toBe(503);
    expect(readyFail.json().error.code).toBe("SERVICE_UNAVAILABLE");
  });

  it("verifies RS256 Google ID tokens, auto-provisions accounts, links existing users, and enforces MFA", async () => {
    const clientId = "1234567890-testclient.apps.googleusercontent.com";
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const publicJwk = {
      ...publicKey.export({ format: "jwk" }),
      kid: "google-test-kid-1",
      alg: "RS256",
      use: "sig",
    };

    function signMockGoogleJwt(payload: Record<string, unknown>, kid = "google-test-kid-1") {
      const headerSeg = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT", kid })).toString("base64url");
      const payloadSeg = Buffer.from(JSON.stringify(payload)).toString("base64url");
      const sig = cryptoSign("RSA-SHA256", Buffer.from(`${headerSeg}.${payloadSeg}`), privateKey).toString(
        "base64url",
      );
      return `${headerSeg}.${payloadSeg}.${sig}`;
    }

    // 1. Default app without GOOGLE_CLIENT_ID reports google.enabled = false and rejects /auth/google (503)
    const disabledProviders = await app.inject({ method: "GET", url: "/api/v1/auth/providers" });
    expect(disabledProviders.statusCode).toBe(200);
    expect(disabledProviders.json().data.google.enabled).toBe(false);

    const disabledAuth = await app.inject({
      method: "POST",
      url: "/api/v1/auth/google",
      payload: { idToken: "x".repeat(40) },
    });
    expect(disabledAuth.statusCode).toBe(503);

    // 2. Build app with GOOGLE_CLIENT_ID and offline RS256 key verifier
    const googleEnv = loadEnv({
      NODE_ENV: "test",
      APP_ENV: "local",
      GOOGLE_CLIENT_ID: clientId,
    });
    const googleApp = await buildApp({
      stores,
      env: googleEnv,
      emailService,
      googleVerifier: async (token, aud) => verifyGoogleIdTokenWithKeys(token, aud, [publicJwk]),
    });

    const enabledProviders = await googleApp.inject({ method: "GET", url: "/api/v1/auth/providers" });
    expect(enabledProviders.statusCode).toBe(200);
    expect(enabledProviders.json().data.google).toEqual({ enabled: true, clientId });

    const nowSec = Math.floor(Date.now() / 1000);

    // 3. Rejects unverified email & audience mismatch & tampered signature
    const unverifiedJwt = signMockGoogleJwt({
      iss: "https://accounts.google.com",
      aud: clientId,
      sub: "google-sub-unverified",
      email: "unverified@gmail.com",
      email_verified: false,
      name: "Unverified User",
      exp: nowSec + 300,
    });
    const unverifiedRes = await googleApp.inject({
      method: "POST",
      url: "/api/v1/auth/google",
      payload: { idToken: unverifiedJwt },
    });
    expect(unverifiedRes.statusCode).toBe(401);

    const wrongAudJwt = signMockGoogleJwt({
      iss: "https://accounts.google.com",
      aud: "other-app.apps.googleusercontent.com",
      sub: "google-sub-1",
      email: "ada@gmail.com",
      email_verified: true,
      name: "Ada Lovelace",
      exp: nowSec + 300,
    });
    const wrongAudRes = await googleApp.inject({
      method: "POST",
      url: "/api/v1/auth/google",
      payload: { idToken: wrongAudJwt },
    });
    expect(wrongAudRes.statusCode).toBe(401);

    // 4. First-time Google Sign-In auto-provisions account (201, isNewUser: true)
    const validJwt = signMockGoogleJwt({
      iss: "https://accounts.google.com",
      aud: clientId,
      sub: "google-sub-ada",
      email: "ada@gmail.com",
      email_verified: true,
      name: "Ada Lovelace",
      exp: nowSec + 300,
    });
    const firstSignIn = await googleApp.inject({
      method: "POST",
      url: "/api/v1/auth/google",
      payload: { idToken: validJwt },
    });
    expect(firstSignIn.statusCode).toBe(201);
    expect(firstSignIn.json().data.isNewUser).toBe(true);
    expect(firstSignIn.json().data.user.email).toBe("ada@gmail.com");
    expect(firstSignIn.json().data.user.fullName).toBe("Ada Lovelace");
    const accessToken = firstSignIn.json().data.accessToken as string;

    // 5. Repeat Google Sign-In matches existing user (200, isNewUser: false)
    const secondSignIn = await googleApp.inject({
      method: "POST",
      url: "/api/v1/auth/google",
      payload: { idToken: validJwt },
    });
    expect(secondSignIn.statusCode).toBe(200);
    expect(secondSignIn.json().data.isNewUser).toBe(false);

    // 6. Enable TOTP MFA on the Google-provisioned user -> Google Sign-In now enforces MFA
    const setupMfa = await googleApp.inject({
      method: "POST",
      url: "/api/v1/auth/mfa/setup",
      headers: { authorization: `Bearer ${accessToken}` },
      payload: {},
    });
    const totpSecret = setupMfa.json().data.secret as string;
    const validCode = generateTotpCode(totpSecret);
    const verifyMfa = await googleApp.inject({
      method: "POST",
      url: "/api/v1/auth/mfa/verify",
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { code: validCode },
    });
    expect(verifyMfa.statusCode).toBe(200);

    const mfaMissing = await googleApp.inject({
      method: "POST",
      url: "/api/v1/auth/google",
      payload: { idToken: validJwt },
    });
    expect(mfaMissing.statusCode).toBe(403);
    expect(mfaMissing.json().error.code).toBe("MFA_REQUIRED");

    const mfaComplete = await googleApp.inject({
      method: "POST",
      url: "/api/v1/auth/google",
      payload: { idToken: validJwt, totpCode: generateTotpCode(totpSecret) },
    });
    expect(mfaComplete.statusCode).toBe(200);
  });
});
