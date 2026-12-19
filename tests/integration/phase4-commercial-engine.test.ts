import { beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../server/src/app.js";
import { computeHmacSha512Hex, hashPassword } from "../../server/src/core/crypto.js";
import { loadEnv } from "../../server/src/core/env.js";
import { createInMemoryStores } from "../../server/src/repositories/memory/in-memory-stores.js";

describe("Phase 4 Commercial Engine: Packages, Paystack, Offline Maker-Checker, Entitlements & Revocation", () => {
  const env = loadEnv({
    PAYSTACK_WEBHOOK_SECRET: "whsec_test_phase4_secret",
    PLATFORM_FEE_BPS: "500",
  });
  let app: Awaited<ReturnType<typeof buildApp>>;
  let stores: ReturnType<typeof createInMemoryStores>;

  beforeEach(async () => {
    stores = createInMemoryStores();
    app = await buildApp({ stores, env });
  });

  async function registerUser(email: string, fullName: string) {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: { email, password: "StrongPassword123!", fullName },
    });
    expect(res.statusCode).toBe(201);
    return res.json() as {
      success: true;
      data: { user: { id: string; email: string }; accessToken: string };
    };
  }

  async function createTenant(ownerToken: string, name: string, slug: string) {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/tenants",
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { name, slug },
    });
    expect(res.statusCode).toBe(201);
    return res.json().data as { id: string; slug: string };
  }

  async function inviteAndAccept(
    ownerToken: string,
    tenantId: string,
    email: string,
    memberToken: string,
    roles: string[],
  ) {
    const inv = await app.inject({
      method: "POST",
      url: "/api/v1/users/invitations",
      headers: { authorization: `Bearer ${ownerToken}`, "x-tenant-id": tenantId },
      payload: { email, roles },
    });
    expect(inv.statusCode).toBe(201);

    const accept = await app.inject({
      method: "POST",
      url: "/api/v1/users/invitations/accept",
      headers: { authorization: `Bearer ${memberToken}` },
      payload: { token: inv.json().data.token },
    });
    expect(accept.statusCode).toBe(200);
  }

  function signPaystack(bodyObj: Record<string, unknown>) {
    const payload = JSON.stringify(bodyObj);
    const signature = computeHmacSha512Hex(payload, env.PAYSTACK_WEBHOOK_SECRET);
    return { payload, signature };
  }

  it("handles Paystack subaccount split, HMAC webhook verification, idempotent replay, and renewal extension", async () => {
    const owner = await registerUser("owner-pay@edu.ng", "Pay Owner");
    const student = await registerUser("student-pay@edu.ng", "Pay Student");
    const otherOwner = await registerUser("other-pay@edu.ng", "Other Owner");

    const tenant = await createTenant(owner.data.accessToken, "Lagos Exam Hub", "lagos-exam");
    const otherTenant = await createTenant(otherOwner.data.accessToken, "Other School", "other-school");
    const ownerHeaders = { authorization: `Bearer ${owner.data.accessToken}`, "x-tenant-id": tenant.id };
    const studentHeaders = { authorization: `Bearer ${student.data.accessToken}`, "x-tenant-id": tenant.id };

    await inviteAndAccept(owner.data.accessToken, tenant.id, "student-pay@edu.ng", student.data.accessToken, ["STUDENT"]);

    // Configure Paystack subaccount
    const patchTenant = await app.inject({
      method: "PATCH",
      url: "/api/v1/tenants/current",
      headers: ownerHeaders,
      payload: { paystackSubaccountCode: "ACCT_lagosHub01" },
    });
    expect(patchTenant.statusCode).toBe(200);
    expect(patchTenant.json().data.paystackSubaccountCode).toBe("ACCT_lagosHub01");

    // Create 2 courses in Tenant A and 1 course in Tenant B
    const c1 = await app.inject({
      method: "POST",
      url: "/api/v1/courses",
      headers: ownerHeaders,
      payload: { title: "WAEC Maths", slug: "waec-maths" },
    });
    const c2 = await app.inject({
      method: "POST",
      url: "/api/v1/courses",
      headers: ownerHeaders,
      payload: { title: "WAEC English", slug: "waec-english" },
    });
    const otherCourse = await app.inject({
      method: "POST",
      url: "/api/v1/courses",
      headers: { authorization: `Bearer ${otherOwner.data.accessToken}`, "x-tenant-id": otherTenant.id },
      payload: { title: "Foreign Course", slug: "foreign-course" },
    });
    const course1Id = c1.json().data.id as string;
    const course2Id = c2.json().data.id as string;
    const foreignCourseId = otherCourse.json().data.id as string;

    // Cross-tenant course ID in package creation is rejected
    const badPkg = await app.inject({
      method: "POST",
      url: "/api/v1/packages",
      headers: ownerHeaders,
      payload: {
        name: "Invalid Bundle",
        slug: "invalid-bundle",
        priceKobo: 1_000_000,
        accessMode: "ROLLING_DAYS",
        durationDays: 30,
        courseIds: [foreignCourseId],
      },
    });
    expect(badPkg.statusCode).toBe(400);

    // Create 30-day rolling package (₦15,000.00 = 1,500,000 kobo)
    const pkgRes = await app.inject({
      method: "POST",
      url: "/api/v1/packages",
      headers: ownerHeaders,
      payload: {
        name: "WAEC Core 30-Day Pass",
        slug: "waec-core-30d",
        priceKobo: 1_500_000,
        accessMode: "ROLLING_DAYS",
        durationDays: 30,
        courseIds: [course1Id, course2Id],
      },
    });
    expect(pkgRes.statusCode).toBe(201);
    const packageId = pkgRes.json().data.id as string;

    // Student initiates Paystack checkout
    const checkout1 = await app.inject({
      method: "POST",
      url: "/api/v1/payments/checkout/paystack",
      headers: studentHeaders,
      payload: { packageId },
    });
    expect(checkout1.statusCode).toBe(201);
    const ck1 = checkout1.json().data;
    expect(ck1.split.subaccountCode).toBe("ACCT_lagosHub01");
    expect(ck1.split.platformFeeKobo).toBe(75_000); // 5% of 1,500,000
    expect(ck1.split.institutionNetKobo).toBe(1_425_000);

    // Invalid webhook signature must be rejected (401)
    const forgedWebhook = await app.inject({
      method: "POST",
      url: "/api/v1/webhooks/paystack",
      headers: { "content-type": "application/json", "x-paystack-signature": "deadbeef" },
      payload: JSON.stringify({ event: "charge.success", data: { id: "evt-1", reference: ck1.reference } }),
    });
    expect(forgedWebhook.statusCode).toBe(401);

    // Deliver valid signed charge.success webhook
    const wh1 = signPaystack({
      event: "charge.success",
      data: { id: "evt-1001", reference: ck1.reference, amount: 1_500_000, currency: "NGN" },
    });
    const wh1Res = await app.inject({
      method: "POST",
      url: "/api/v1/webhooks/paystack",
      headers: { "content-type": "application/json", "x-paystack-signature": wh1.signature },
      payload: wh1.payload,
    });
    expect(wh1Res.statusCode).toBe(200);
    expect(wh1Res.json().data.idempotentReplay).toBe(false);

    // Check student's entitlement and 2 course enrolments
    const ent1Res = await app.inject({ method: "GET", url: "/api/v1/entitlements/mine", headers: studentHeaders });
    expect(ent1Res.statusCode).toBe(200);
    expect(ent1Res.json().data).toHaveLength(1);
    const firstExpiresAt = new Date(ent1Res.json().data[0].expiresAt as string).getTime();

    const enr1Res = await app.inject({ method: "GET", url: "/api/v1/enrolments/mine", headers: studentHeaders });
    expect(enr1Res.statusCode).toBe(200);
    expect(enr1Res.json().data).toHaveLength(2);

    // Replay the EXACT same webhook -> idempotent, must NOT double-extend expiresAt
    const wh1Replay = await app.inject({
      method: "POST",
      url: "/api/v1/webhooks/paystack",
      headers: { "content-type": "application/json", "x-paystack-signature": wh1.signature },
      payload: wh1.payload,
    });
    expect(wh1Replay.statusCode).toBe(200);
    expect(wh1Replay.json().data.idempotentReplay).toBe(true);

    const entAfterReplay = await app.inject({ method: "GET", url: "/api/v1/entitlements/mine", headers: studentHeaders });
    expect(new Date(entAfterReplay.json().data[0].expiresAt as string).getTime()).toBe(firstExpiresAt);

    // Renewal purchase while still active -> extends from max(now, old_expires_at) by +30 days
    const checkout2 = await app.inject({
      method: "POST",
      url: "/api/v1/payments/checkout/paystack",
      headers: studentHeaders,
      payload: { packageId },
    });
    expect(checkout2.statusCode).toBe(201);
    const ref2 = checkout2.json().data.reference as string;

    const wh2 = signPaystack({
      event: "charge.success",
      data: { id: "evt-1002", reference: ref2, amount: 1_500_000, currency: "NGN" },
    });
    const wh2Res = await app.inject({
      method: "POST",
      url: "/api/v1/webhooks/paystack",
      headers: { "content-type": "application/json", "x-paystack-signature": wh2.signature },
      payload: wh2.payload,
    });
    expect(wh2Res.statusCode).toBe(200);

    const entAfterRenew = await app.inject({ method: "GET", url: "/api/v1/entitlements/mine", headers: studentHeaders });
    const renewedExpiresAt = new Date(entAfterRenew.json().data[0].expiresAt as string).getTime();
    const expectedRenewMs = firstExpiresAt + 30 * 24 * 60 * 60 * 1000;
    expect(Math.abs(renewedExpiresAt - expectedRenewMs)).toBeLessThan(1000);
  });

  it("enforces offline receipt isolation, single-step vs two-step maker-checker approval, and rejection", async () => {
    const owner = await registerUser("owner-off@edu.ng", "Offline Owner");
    const finance = await registerUser("finance-off@edu.ng", "Finance Officer");
    const student = await registerUser("student-off@edu.ng", "Offline Student");

    const tenant = await createTenant(owner.data.accessToken, "Abuja Finance Hub", "abuja-fin");
    const ownerHeaders = { authorization: `Bearer ${owner.data.accessToken}`, "x-tenant-id": tenant.id };
    const financeHeaders = { authorization: `Bearer ${finance.data.accessToken}`, "x-tenant-id": tenant.id };
    const studentHeaders = { authorization: `Bearer ${student.data.accessToken}`, "x-tenant-id": tenant.id };

    await inviteAndAccept(owner.data.accessToken, tenant.id, "finance-off@edu.ng", finance.data.accessToken, ["FINANCE_OFFICER"]);
    await inviteAndAccept(owner.data.accessToken, tenant.id, "student-off@edu.ng", student.data.accessToken, ["STUDENT"]);

    const course = await app.inject({
      method: "POST",
      url: "/api/v1/courses",
      headers: ownerHeaders,
      payload: { title: "JAMB Biology", slug: "jamb-bio" },
    });
    const pkg = await app.inject({
      method: "POST",
      url: "/api/v1/packages",
      headers: ownerHeaders,
      payload: {
        name: "JAMB Bio Pass",
        slug: "jamb-bio-pass",
        priceKobo: 800_000,
        accessMode: "ROLLING_DAYS",
        durationDays: 45,
        courseIds: [course.json().data.id],
      },
    });
    const packageId = pkg.json().data.id as string;

    // Receipt upload intent & spoofed receipt key rejection
    const receiptIntent = await app.inject({
      method: "POST",
      url: "/api/v1/payments/offline/receipt-upload-intent",
      headers: studentHeaders,
      payload: { fileName: "gtbank-teller.pdf", mimeType: "application/pdf", sizeBytes: 50_000 },
    });
    expect(receiptIntent.statusCode).toBe(201);
    const validReceiptKey = receiptIntent.json().data.storageKey as string;
    expect(validReceiptKey.startsWith(`tenants/${tenant.id}/receipts/`)).toBe(true);

    const spoofedOffline = await app.inject({
      method: "POST",
      url: "/api/v1/payments/offline",
      headers: studentHeaders,
      payload: {
        packageId,
        method: "OFFLINE_BANK_TRANSFER",
        externalReference: "GTB-9999",
        receiptStorageKey: "tenants/other-tenant/receipts/hack.pdf",
      },
    });
    expect(spoofedOffline.statusCode).toBe(400);

    // Enable two-step Maker-Checker on tenant
    await app.inject({
      method: "PATCH",
      url: "/api/v1/tenants/current",
      headers: ownerHeaders,
      payload: { requireOfflineMakerChecker: true },
    });

    const offSubmit = await app.inject({
      method: "POST",
      url: "/api/v1/payments/offline",
      headers: studentHeaders,
      payload: {
        packageId,
        method: "OFFLINE_BANK_TRANSFER",
        externalReference: "GTB-2026-1001",
        receiptStorageKey: validReceiptKey,
      },
    });
    expect(offSubmit.statusCode).toBe(201);
    const paymentId = offSubmit.json().data.id as string;

    // Step 1 (Maker): Finance Officer verifies -> MAKER_VERIFIED, no entitlement yet
    const step1 = await app.inject({
      method: "POST",
      url: `/api/v1/payments/${paymentId}/approve`,
      headers: financeHeaders,
      payload: { notes: "Bank credit matched" },
    });
    expect(step1.statusCode).toBe(200);
    expect(step1.json().data.awaitingCheckerApproval).toBe(true);
    expect(step1.json().data.payment.status).toBe("MAKER_VERIFIED");

    const entsBeforeStep2 = await app.inject({
      method: "GET",
      url: "/api/v1/entitlements/mine",
      headers: studentHeaders,
    });
    expect(entsBeforeStep2.json().data).toHaveLength(0);

    // Same Finance Officer CANNOT perform Step 2 (Checker)
    const selfCheck = await app.inject({
      method: "POST",
      url: `/api/v1/payments/${paymentId}/approve`,
      headers: financeHeaders,
      payload: {},
    });
    expect(selfCheck.statusCode).toBe(403);

    // Different approver (Owner) performs Step 2 -> SUCCEEDED + entitlement granted
    const step2 = await app.inject({
      method: "POST",
      url: `/api/v1/payments/${paymentId}/approve`,
      headers: ownerHeaders,
      payload: { notes: "Final approval granted" },
    });
    expect(step2.statusCode).toBe(200);
    expect(step2.json().data.awaitingCheckerApproval).toBe(false);
    expect(step2.json().data.payment.status).toBe("SUCCEEDED");
    expect(step2.json().data.entitlement.status).toBe("ACTIVE");

    // Submit a second offline payment and reject it
    const badSubmit = await app.inject({
      method: "POST",
      url: "/api/v1/payments/offline",
      headers: studentHeaders,
      payload: { packageId, method: "OFFLINE_CASH", externalReference: "CASH-FAKE-1" },
    });
    const rejectRes = await app.inject({
      method: "POST",
      url: `/api/v1/payments/${badSubmit.json().data.id}/reject`,
      headers: financeHeaders,
      payload: { reason: "Receipt amount did not match" },
    });
    expect(rejectRes.statusCode).toBe(200);
    expect(rejectRes.json().data.status).toBe("REJECTED");
  });

  it("revokes entitlements immediately on manual refund and verified Paystack chargeback webhook", async () => {
    const owner = await registerUser("owner-rev@edu.ng", "Revoke Owner");
    const student1 = await registerUser("student-rev1@edu.ng", "Student One");
    const student2 = await registerUser("student-rev2@edu.ng", "Student Two");

    const tenant = await createTenant(owner.data.accessToken, "Kano Prep", "kano-prep-p4");
    const ownerHeaders = { authorization: `Bearer ${owner.data.accessToken}`, "x-tenant-id": tenant.id };
    const s1Headers = { authorization: `Bearer ${student1.data.accessToken}`, "x-tenant-id": tenant.id };
    const s2Headers = { authorization: `Bearer ${student2.data.accessToken}`, "x-tenant-id": tenant.id };

    await inviteAndAccept(owner.data.accessToken, tenant.id, "student-rev1@edu.ng", student1.data.accessToken, ["STUDENT"]);
    await inviteAndAccept(owner.data.accessToken, tenant.id, "student-rev2@edu.ng", student2.data.accessToken, ["STUDENT"]);

    const course = await app.inject({
      method: "POST",
      url: "/api/v1/courses",
      headers: ownerHeaders,
      payload: { title: "WAEC Economics", slug: "waec-econ" },
    });
    const pkg = await app.inject({
      method: "POST",
      url: "/api/v1/packages",
      headers: ownerHeaders,
      payload: {
        name: "Econ 30d",
        slug: "econ-30d",
        priceKobo: 500_000,
        accessMode: "ROLLING_DAYS",
        durationDays: 30,
        courseIds: [course.json().data.id],
      },
    });
    const packageId = pkg.json().data.id as string;

    // Student 1: single-step offline payment -> approved -> manually refunded
    const off1 = await app.inject({
      method: "POST",
      url: "/api/v1/payments/offline",
      headers: s1Headers,
      payload: { packageId, method: "OFFLINE_CASH", externalReference: "CASH-101" },
    });
    const off1Id = off1.json().data.id as string;
    await app.inject({ method: "POST", url: `/api/v1/payments/${off1Id}/approve`, headers: ownerHeaders, payload: {} });

    const refundRes = await app.inject({
      method: "POST",
      url: `/api/v1/payments/${off1Id}/refund`,
      headers: ownerHeaders,
      payload: { reason: "Duplicate payment requested refund" },
    });
    expect(refundRes.statusCode).toBe(200);
    expect(refundRes.json().data.entitlementRevoked).toBe(true);
    expect(refundRes.json().data.revokedEnrolmentCount).toBe(1);

    const s1Ent = await app.inject({ method: "GET", url: "/api/v1/entitlements/mine", headers: s1Headers });
    expect(s1Ent.json().data[0].status).toBe("REVOKED");
    const s1Enr = await app.inject({ method: "GET", url: "/api/v1/enrolments/mine", headers: s1Headers });
    expect(s1Enr.json().data[0].status).toBe("REVOKED");

    // Student 2: Paystack checkout -> settled -> charge.dispute.create webhook -> immediate revocation
    const ck2 = await app.inject({
      method: "POST",
      url: "/api/v1/payments/checkout/paystack",
      headers: s2Headers,
      payload: { packageId },
    });
    const ref2 = ck2.json().data.reference as string;
    const settleWh = signPaystack({
      event: "charge.success",
      data: { id: "evt-s2-ok", reference: ref2, amount: 500_000, currency: "NGN" },
    });
    await app.inject({
      method: "POST",
      url: "/api/v1/webhooks/paystack",
      headers: { "content-type": "application/json", "x-paystack-signature": settleWh.signature },
      payload: settleWh.payload,
    });

    const disputeWh = signPaystack({
      event: "charge.dispute.create",
      data: { id: "evt-s2-dispute", transaction: { reference: ref2 } },
    });
    const disputeRes = await app.inject({
      method: "POST",
      url: "/api/v1/webhooks/paystack",
      headers: { "content-type": "application/json", "x-paystack-signature": disputeWh.signature },
      payload: disputeWh.payload,
    });
    expect(disputeRes.statusCode).toBe(200);
    expect(disputeRes.json().data.entitlementRevoked).toBe(true);

    const s2Ent = await app.inject({ method: "GET", url: "/api/v1/entitlements/mine", headers: s2Headers });
    expect(s2Ent.json().data[0].status).toBe("REVOKED");
    expect(s2Ent.json().data[0].revokedReason).toBe("PAYMENT_CHARGEBACK");
  });

  it("supports fixed-cohort packages, soft-freeze protections for paid learners, and entitlement expiry sweep", async () => {
    await stores.users.createUser({
      email: "super-p4@edu.local",
      passwordHash: hashPassword("StrongPassword123!"),
      fullName: "Super Admin P4",
      isMinor: false,
      platformRoles: ["SUPER_ADMIN"],
    });
    const superLogin = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: "super-p4@edu.local", password: "StrongPassword123!" },
    });
    const superToken = superLogin.json().data.accessToken as string;

    const owner = await registerUser("owner-coh@edu.ng", "Cohort Owner");
    const student = await registerUser("student-coh@edu.ng", "Cohort Student");

    const tenant = await createTenant(owner.data.accessToken, "Cohort Academy", "cohort-academy");
    const ownerHeaders = { authorization: `Bearer ${owner.data.accessToken}`, "x-tenant-id": tenant.id };
    const studentHeaders = { authorization: `Bearer ${student.data.accessToken}`, "x-tenant-id": tenant.id };

    await inviteAndAccept(owner.data.accessToken, tenant.id, "student-coh@edu.ng", student.data.accessToken, ["STUDENT"]);

    const course = await app.inject({
      method: "POST",
      url: "/api/v1/courses",
      headers: ownerHeaders,
      payload: { title: "2027 Cohort Coding", slug: "cohort-coding" },
    });

    const cohortStart = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const cohortEnd = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString();
    const pkg = await app.inject({
      method: "POST",
      url: "/api/v1/packages",
      headers: ownerHeaders,
      payload: {
        name: "Jan 2027 Cohort",
        slug: "jan-2027-cohort",
        priceKobo: 2_000_000,
        accessMode: "FIXED_COHORT",
        cohortStartAt: cohortStart,
        cohortEndAt: cohortEnd,
        courseIds: [course.json().data.id],
      },
    });
    expect(pkg.statusCode).toBe(201);
    const packageId = pkg.json().data.id as string;

    // Student pays offline and owner approves before soft freeze
    const off = await app.inject({
      method: "POST",
      url: "/api/v1/payments/offline",
      headers: studentHeaders,
      payload: { packageId, method: "OFFLINE_BANK_TRANSFER", externalReference: "COH-001" },
    });
    await app.inject({
      method: "POST",
      url: `/api/v1/payments/${off.json().data.id}/approve`,
      headers: ownerHeaders,
      payload: {},
    });

    // Soft-freeze tenant: new checkouts are blocked, but existing paid student keeps reading entitlements
    await app.inject({
      method: "POST",
      url: `/api/v1/tenants/${tenant.id}/status`,
      headers: { authorization: `Bearer ${superToken}` },
      payload: { status: "SOFT_FROZEN", reason: "Subscription grace period" },
    });

    const blockedCheckout = await app.inject({
      method: "POST",
      url: "/api/v1/payments/checkout/paystack",
      headers: studentHeaders,
      payload: { packageId },
    });
    expect(blockedCheckout.statusCode).toBe(403);
    expect(blockedCheckout.json().error.code).toBe("TENANT_SOFT_FROZEN");

    const studentStillReads = await app.inject({
      method: "GET",
      url: "/api/v1/entitlements/mine",
      headers: studentHeaders,
    });
    expect(studentStillReads.statusCode).toBe(200);
    expect(studentStillReads.json().data[0].status).toBe("ACTIVE");

    // Run expiry sweep after cohortEnd -> transitions entitlement & enrolment to EXPIRED
    const afterCohortEnd = new Date(Date.now() + 11 * 24 * 60 * 60 * 1000).toISOString();
    const sweepRes = await app.inject({
      method: "POST",
      url: "/api/v1/entitlements/sweep-expired",
      headers: ownerHeaders,
      payload: { asOf: afterCohortEnd },
    });
    expect(sweepRes.statusCode).toBe(200);
    expect(sweepRes.json().data.expiredEntitlementCount).toBe(1);
    expect(sweepRes.json().data.expiredEnrolmentCount).toBe(1);

    const afterSweep = await app.inject({
      method: "GET",
      url: "/api/v1/entitlements/mine",
      headers: studentHeaders,
    });
    expect(afterSweep.json().data[0].status).toBe("EXPIRED");
  });
});
