import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  approveOfflinePaymentSchema,
  createReceiptUploadIntentSchema,
  initiatePaystackCheckoutSchema,
  MAX_RECEIPT_SIZE_BYTES,
  paymentListQuerySchema,
  PERMISSIONS,
  refundPaymentSchema,
  rejectOfflinePaymentSchema,
  submitOfflinePaymentSchema,
  type PaymentView,
  type PaystackCheckoutView,
  type ReceiptUploadIntentView,
} from "@edu/types";
import { verifyHmacSha512Hex } from "../../core/crypto.js";
import type { AppEnv } from "../../core/env.js";
import { ok } from "../../core/envelope.js";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from "../../core/errors.js";
import { requirePermission } from "../../core/rbac.js";
import { requireTenantWritable } from "../../core/tenant-context.js";
import { createR2UploadUrl } from "../../integrations/cloudflare.js";
import {
  initializePaystackTransaction,
  verifyPaystackTransaction,
} from "../../integrations/paystack.js";
import type {
  LearningPackageRecord,
  PackageSnapshot,
  PaymentRecord,
  PlatformStores,
} from "../../repositories/contracts.js";

function toPaymentView(p: PaymentRecord): PaymentView {
  return {
    id: p.id,
    tenantId: p.tenantId,
    packageId: p.packageId,
    packageName: p.packageName,
    studentUserId: p.studentUserId,
    studentEmail: p.studentEmail,
    studentFullName: p.studentFullName,
    submittedByUserId: p.submittedByUserId,
    method: p.method,
    status: p.status,
    amountKobo: p.amountKobo,
    platformFeeKobo: p.platformFeeKobo,
    institutionNetKobo: p.institutionNetKobo,
    currency: p.currency,
    reference: p.reference,
    externalReference: p.externalReference,
    paystackSubaccountCode: p.paystackSubaccountCode,
    receiptStorageKey: p.receiptStorageKey,
    notes: p.notes,
    makerUserId: p.makerUserId,
    makerVerifiedAt: p.makerVerifiedAt ? p.makerVerifiedAt.toISOString() : null,
    approvedByUserId: p.approvedByUserId,
    approvedAt: p.approvedAt ? p.approvedAt.toISOString() : null,
    rejectedReason: p.rejectedReason,
    refundedAt: p.refundedAt ? p.refundedAt.toISOString() : null,
    refundReason: p.refundReason,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

function buildPackageSnapshot(pkg: LearningPackageRecord): PackageSnapshot {
  return {
    packageId: pkg.id,
    name: pkg.name,
    priceKobo: pkg.priceKobo,
    accessMode: pkg.accessMode,
    durationDays: pkg.durationDays,
    cohortStartAt: pkg.cohortStartAt ? pkg.cohortStartAt.toISOString() : null,
    cohortEndAt: pkg.cohortEndAt ? pkg.cohortEndAt.toISOString() : null,
    courseIds: [...pkg.courseIds],
  };
}

function sanitizeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "receipt";
}

function computeSplit(amountKobo: number, platformFeeBps: number) {
  const platformFeeKobo = Math.round((amountKobo * platformFeeBps) / 10_000);
  const institutionNetKobo = Math.max(0, amountKobo - platformFeeKobo);
  return { platformFeeKobo, institutionNetKobo };
}

async function resolveTargetStudentId(
  request: FastifyRequest,
  stores: PlatformStores,
  requestedStudentUserId?: string,
): Promise<string> {
  const tenantCtx = request.tenantCtx!;
  const actorId = request.auth!.userId;
  const targetId = requestedStudentUserId ?? actorId;

  if (targetId === actorId) {
    return actorId;
  }

  const targetMember = await stores.tenants.findMembership(tenantCtx.tenant.id, targetId);
  if (!targetMember || targetMember.status !== "ACTIVE") {
    throw new NotFoundError("Target student is not an active member of this tenant");
  }

  const isPrivileged =
    tenantCtx.permissions.has(PERMISSIONS.PAYMENTS_READ) ||
    tenantCtx.permissions.has(PERMISSIONS.PACKAGES_MANAGE) ||
    tenantCtx.permissions.has(PERMISSIONS.USERS_READ);

  if (isPrivileged) {
    return targetId;
  }

  // Parents/guardians can purchase on behalf of their linked child
  const linkedChildren = await stores.tenants.listLinkedChildren(tenantCtx.tenant.id, actorId);
  if (linkedChildren.some((c) => c.childUserId === targetId)) {
    return targetId;
  }

  throw new ForbiddenError("You are not authorized to initiate a payment for this learner");
}

async function activatePaymentEntitlement(
  stores: PlatformStores,
  payment: PaymentRecord,
  now = new Date(),
) {
  const snap = payment.packageSnapshot;
  return stores.commercial.grantOrExtendEntitlement({
    tenantId: payment.tenantId,
    userId: payment.studentUserId,
    packageId: payment.packageId,
    courseIds: snap.courseIds,
    accessMode: snap.accessMode,
    durationDays: snap.durationDays,
    cohortStartAt: snap.cohortStartAt ? new Date(snap.cohortStartAt) : null,
    cohortEndAt: snap.cohortEndAt ? new Date(snap.cohortEndAt) : null,
    paymentId: payment.id,
    now,
  });
}

const paystackWebhookPayloadSchema = z.object({
  event: z.string().min(1),
  data: z
    .object({
      id: z.union([z.string(), z.number()]).optional(),
      reference: z.string().optional(),
      transaction_reference: z.string().optional(),
      transaction: z.object({ reference: z.string().optional() }).optional(),
      amount: z.number().int().optional(),
      currency: z.string().optional(),
      status: z.string().optional(),
      resolution: z.string().optional(),
    })
    .passthrough(),
});

export function registerPaymentRoutes(
  app: FastifyInstance,
  stores: PlatformStores,
  resolveTenant: (req: never) => Promise<void>,
  env: AppEnv,
) {
  // --- List Payments ---

  app.get(
    "/payments",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.PAYMENTS_READ)] },
    async (request, reply) => {
      const query = paymentListQuerySchema.parse(request.query ?? {});
      const list = await stores.commercial.listPaymentsForTenant(request.tenantCtx!.tenant.id, query);
      return reply.send(ok(list.map(toPaymentView)));
    },
  );

  app.get(
    "/payments/mine",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.TENANT_READ)] },
    async (request, reply) => {
      const list = await stores.commercial.listPaymentsForTenant(request.tenantCtx!.tenant.id, {
        studentUserId: request.auth!.userId,
      });
      return reply.send(ok(list.map(toPaymentView)));
    },
  );

  // --- Paystack Checkout (Subaccount / Split) ---

  app.post(
    "/payments/checkout/paystack",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.TENANT_READ)] },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      requireTenantWritable(tenantCtx.tenant.status);

      const input = initiatePaystackCheckoutSchema.parse(request.body);
      const pkg = await stores.commercial.findPackageByIdForTenant(
        tenantCtx.tenant.id,
        input.packageId,
      );
      if (!pkg || !pkg.isActive) {
        throw new NotFoundError("Active learning package not found");
      }

      const studentUserId = await resolveTargetStudentId(request, stores, input.studentUserId);
      const { platformFeeKobo, institutionNetKobo } = computeSplit(
        pkg.priceKobo,
        env.PLATFORM_FEE_BPS,
      );
      const reference = `edu_${tenantCtx.tenant.slug}_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
      const payerEmail = request.auth!.email;
      const defaultCallbackUrl = `${env.APP_BASE_URL.replace(/\/$/, "")}/t/${tenantCtx.tenant.slug}/packages`;

      const paystackInit = await initializePaystackTransaction(env, {
        email: payerEmail,
        amountKobo: pkg.priceKobo,
        reference,
        callbackUrl: input.callbackUrl ?? defaultCallbackUrl,
        subaccountCode: tenantCtx.tenant.paystackSubaccountCode,
        platformFeeKobo,
        metadata: {
          tenantId: tenantCtx.tenant.id,
          tenantSlug: tenantCtx.tenant.slug,
          packageId: pkg.id,
          studentUserId,
        },
      });

      const payment = await stores.commercial.createPayment({
        tenantId: tenantCtx.tenant.id,
        packageId: pkg.id,
        studentUserId,
        submittedByUserId: request.auth!.userId,
        method: "PAYSTACK",
        amountKobo: pkg.priceKobo,
        platformFeeKobo,
        institutionNetKobo,
        reference: paystackInit.reference,
        externalReference: null,
        paystackSubaccountCode: tenantCtx.tenant.paystackSubaccountCode,
        receiptStorageKey: null,
        notes: null,
        packageSnapshot: buildPackageSnapshot(pkg),
      });

      await stores.audit.append({
        tenantId: tenantCtx.tenant.id,
        actorUserId: request.auth!.userId,
        action: "payments.paystack_checkout_initiated",
        resourceType: "payment",
        resourceId: payment.id,
        metadata: {
          reference: paystackInit.reference,
          providerMode: paystackInit.mode,
          packageId: pkg.id,
          studentUserId,
          amountKobo: payment.amountKobo,
          platformFeeKobo,
          paystackSubaccountCode: tenantCtx.tenant.paystackSubaccountCode,
        },
        ipAddress: request.ip,
      });

      const checkout: PaystackCheckoutView = {
        payment: toPaymentView(payment),
        authorizationUrl: paystackInit.authorizationUrl,
        accessCode: paystackInit.accessCode,
        reference: paystackInit.reference,
        split: {
          subaccountCode: tenantCtx.tenant.paystackSubaccountCode,
          platformFeeKobo,
          institutionNetKobo,
        },
      };

      return reply.status(201).send(ok(checkout));
    },
  );

  app.post(
    "/payments/checkout/paystack/verify",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.TENANT_READ)] },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      const body = z.object({ reference: z.string().min(4).max(120) }).parse(request.body);
      const payment = await stores.commercial.findPaymentByReference(body.reference);
      if (!payment || payment.tenantId !== tenantCtx.tenant.id) {
        throw new NotFoundError("Payment reference not found");
      }

      const actorId = request.auth!.userId;
      const isFinance = tenantCtx.permissions.has(PERMISSIONS.PAYMENTS_READ);
      if (!isFinance && payment.studentUserId !== actorId && payment.submittedByUserId !== actorId) {
        throw new ForbiddenError("You are not authorized to verify this payment");
      }

      if (payment.status === "SUCCEEDED") {
        return reply.send(
          ok({
            payment: toPaymentView(payment),
            verified: true,
            alreadySettled: true,
          }),
        );
      }

      const verification = await verifyPaystackTransaction(env, payment.reference);
      if (!verification.verified) {
        return reply.send(
          ok({
            payment: toPaymentView(payment),
            verified: false,
            alreadySettled: false,
            gatewayStatus: verification.gatewayStatus,
          }),
        );
      }

      if (verification.amountKobo !== null && verification.amountKobo !== payment.amountKobo) {
        throw new ValidationError("Verified Paystack amount does not match payment record");
      }
      if (verification.currency !== "NGN") {
        throw new ValidationError("Verified Paystack currency mismatch");
      }

      const now = new Date();
      const settled = await stores.commercial.updatePayment(payment.tenantId, payment.id, {
        status: "SUCCEEDED",
        approvedAt: now,
      });
      const { entitlement, enrolments } = await activatePaymentEntitlement(stores, settled, now);

      await stores.notifications.create({
        tenantId: payment.tenantId,
        userId: payment.studentUserId,
        type: "PAYMENT_APPROVED",
        title: `Payment Confirmed: ${settled.packageName}`,
        body: `Your Paystack payment (${payment.reference}) was verified and your courses are unlocked.`,
        metadata: { paymentId: payment.id, entitlementId: entitlement.id },
      });

      await stores.audit.append({
        tenantId: payment.tenantId,
        actorUserId: actorId,
        action: "payments.paystack_verified",
        resourceType: "payment",
        resourceId: payment.id,
        metadata: {
          reference: payment.reference,
          providerMode: verification.mode,
          entitlementId: entitlement.id,
          enrolmentCount: enrolments.length,
        },
        ipAddress: request.ip,
      });

      return reply.send(
        ok({
          payment: toPaymentView(settled),
          verified: true,
          alreadySettled: false,
          entitlement: {
            id: entitlement.id,
            status: entitlement.status,
            expiresAt: entitlement.expiresAt.toISOString(),
          },
        }),
      );
    },
  );

  // --- Offline Payments & R2 Receipt Upload Intent ---

  app.post(
    "/payments/offline/receipt-upload-intent",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.TENANT_READ)] },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      requireTenantWritable(tenantCtx.tenant.status);

      const input = createReceiptUploadIntentSchema.parse(request.body);
      const uploadId = randomUUID();
      const safeName = sanitizeFileName(input.fileName);
      const storageKey = `tenants/${tenantCtx.tenant.id}/receipts/${uploadId}-${safeName}`;
      const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

      const intent: ReceiptUploadIntentView = {
        uploadId,
        provider: "CLOUDFLARE_R2",
        storageKey,
        uploadUrl: createR2UploadUrl(env, storageKey, 15 * 60),
        method: "PUT",
        expiresAt,
        maxSizeBytes: MAX_RECEIPT_SIZE_BYTES,
      };

      return reply.status(201).send(ok(intent));
    },
  );

  app.post(
    "/payments/offline",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.TENANT_READ)] },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      requireTenantWritable(tenantCtx.tenant.status);

      const input = submitOfflinePaymentSchema.parse(request.body);
      const pkg = await stores.commercial.findPackageByIdForTenant(
        tenantCtx.tenant.id,
        input.packageId,
      );
      if (!pkg || !pkg.isActive) {
        throw new NotFoundError("Active learning package not found");
      }

      const expectedPrefix = `tenants/${tenantCtx.tenant.id}/receipts/`;
      if (input.receiptStorageKey) {
        if (
          !input.receiptStorageKey.startsWith(expectedPrefix) ||
          input.receiptStorageKey.includes("..")
        ) {
          throw new ValidationError("receiptStorageKey must belong to this tenant receipt namespace");
        }
      }

      const studentUserId = await resolveTargetStudentId(request, stores, input.studentUserId);
      const reference = `off_${tenantCtx.tenant.slug}_${randomUUID().replace(/-/g, "").slice(0, 16)}`;

      const payment = await stores.commercial.createPayment({
        tenantId: tenantCtx.tenant.id,
        packageId: pkg.id,
        studentUserId,
        submittedByUserId: request.auth!.userId,
        method: input.method,
        amountKobo: pkg.priceKobo,
        platformFeeKobo: 0,
        institutionNetKobo: pkg.priceKobo,
        reference,
        externalReference: input.externalReference,
        paystackSubaccountCode: null,
        receiptStorageKey: input.receiptStorageKey ?? null,
        notes: input.notes ?? null,
        packageSnapshot: buildPackageSnapshot(pkg),
      });

      await stores.audit.append({
        tenantId: tenantCtx.tenant.id,
        actorUserId: request.auth!.userId,
        action: "payments.offline_submitted",
        resourceType: "payment",
        resourceId: payment.id,
        metadata: {
          method: input.method,
          externalReference: input.externalReference,
          amountKobo: payment.amountKobo,
          packageId: pkg.id,
          studentUserId,
          hasReceipt: Boolean(input.receiptStorageKey),
        },
        ipAddress: request.ip,
      });

      return reply.status(201).send(ok(toPaymentView(payment)));
    },
  );

  // --- Offline Approval (Single-Step or Configurable Maker-Checker) ---

  app.post(
    "/payments/:id/approve",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.PAYMENTS_OFFLINE_APPROVE)] },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      requireTenantWritable(tenantCtx.tenant.status);

      const params = z.object({ id: z.string().uuid() }).parse(request.params);
      const body = approveOfflinePaymentSchema.parse(request.body ?? {});
      const payment = await stores.commercial.findPaymentByIdForTenant(
        tenantCtx.tenant.id,
        params.id,
      );
      if (!payment) {
        throw new NotFoundError("Payment not found");
      }
      if (payment.method === "PAYSTACK") {
        throw new ValidationError("Online Paystack payments are settled via verified webhooks");
      }
      if (payment.status === "SUCCEEDED") {
        throw new ConflictError("Payment has already been approved");
      }
      if (payment.status !== "PENDING" && payment.status !== "MAKER_VERIFIED") {
        throw new ValidationError(`Cannot approve payment in ${payment.status} status`);
      }

      const now = new Date();
      const actorId = request.auth!.userId;

      if (tenantCtx.tenant.requireOfflineMakerChecker) {
        if (payment.status === "PENDING") {
          const verified = await stores.commercial.updatePayment(tenantCtx.tenant.id, payment.id, {
            status: "MAKER_VERIFIED",
            makerUserId: actorId,
            makerVerifiedAt: now,
            ...(body.notes ? { notes: body.notes } : {}),
          });

          await stores.audit.append({
            tenantId: tenantCtx.tenant.id,
            actorUserId: actorId,
            action: "payments.offline_maker_verified",
            resourceType: "payment",
            resourceId: payment.id,
            metadata: { reference: payment.reference, externalReference: payment.externalReference },
            ipAddress: request.ip,
          });

          return reply.send(
            ok({
              payment: toPaymentView(verified),
              awaitingCheckerApproval: true,
              entitlement: null,
            }),
          );
        }

        // Second step (Checker): must be a different finance approver
        if (payment.makerUserId === actorId) {
          throw new ForbiddenError(
            "Maker-checker policy requires a different approver to complete final approval",
          );
        }
      }

      const approved = await stores.commercial.updatePayment(tenantCtx.tenant.id, payment.id, {
        status: "SUCCEEDED",
        approvedByUserId: actorId,
        approvedAt: now,
        ...(body.notes ? { notes: body.notes } : {}),
      });

      const { entitlement, enrolments } = await activatePaymentEntitlement(stores, approved, now);

      await stores.notifications.create({
        tenantId: tenantCtx.tenant.id,
        userId: approved.studentUserId,
        type: "PAYMENT_APPROVED",
        title: `Payment Approved: ${approved.packageName}`,
        body: `Your offline payment (${approved.externalReference ?? approved.reference}) was approved and access is now active.`,
        metadata: { paymentId: approved.id, entitlementId: entitlement.id },
      });

      await stores.audit.append({
        tenantId: tenantCtx.tenant.id,
        actorUserId: actorId,
        action: "payments.offline_approved",
        resourceType: "payment",
        resourceId: approved.id,
        metadata: {
          reference: approved.reference,
          makerCheckerUsed: tenantCtx.tenant.requireOfflineMakerChecker,
          entitlementId: entitlement.id,
          enrolmentCount: enrolments.length,
        },
        ipAddress: request.ip,
      });

      return reply.send(
        ok({
          payment: toPaymentView(approved),
          awaitingCheckerApproval: false,
          entitlement: {
            id: entitlement.id,
            status: entitlement.status,
            expiresAt: entitlement.expiresAt.toISOString(),
          },
        }),
      );
    },
  );

  app.post(
    "/payments/:id/reject",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.PAYMENTS_OFFLINE_APPROVE)] },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      requireTenantWritable(tenantCtx.tenant.status);

      const params = z.object({ id: z.string().uuid() }).parse(request.params);
      const body = rejectOfflinePaymentSchema.parse(request.body);
      const payment = await stores.commercial.findPaymentByIdForTenant(
        tenantCtx.tenant.id,
        params.id,
      );
      if (!payment) {
        throw new NotFoundError("Payment not found");
      }
      if (payment.status !== "PENDING" && payment.status !== "MAKER_VERIFIED") {
        throw new ValidationError(`Cannot reject payment in ${payment.status} status`);
      }

      const rejected = await stores.commercial.updatePayment(tenantCtx.tenant.id, payment.id, {
        status: "REJECTED",
        rejectedReason: body.reason,
      });

      await stores.notifications.create({
        tenantId: tenantCtx.tenant.id,
        userId: rejected.studentUserId,
        type: "PAYMENT_REJECTED",
        title: `Offline Payment Rejected: ${rejected.packageName}`,
        body: `Reason: ${body.reason}`,
        metadata: { paymentId: rejected.id, reason: body.reason },
      });

      await stores.audit.append({
        tenantId: tenantCtx.tenant.id,
        actorUserId: request.auth!.userId,
        action: "payments.offline_rejected",
        resourceType: "payment",
        resourceId: payment.id,
        metadata: { reason: body.reason },
        ipAddress: request.ip,
      });

      return reply.send(ok(toPaymentView(rejected)));
    },
  );

  // --- Refunds (Immediate Entitlement & Enrolment Revocation) ---

  app.post(
    "/payments/:id/refund",
    { preHandler: [resolveTenant as never, requirePermission(PERMISSIONS.PAYMENTS_REFUND)] },
    async (request, reply) => {
      const tenantCtx = request.tenantCtx!;
      const params = z.object({ id: z.string().uuid() }).parse(request.params);
      const body = refundPaymentSchema.parse(request.body);

      const payment = await stores.commercial.findPaymentByIdForTenant(
        tenantCtx.tenant.id,
        params.id,
      );
      if (!payment) {
        throw new NotFoundError("Payment not found");
      }
      if (payment.status !== "SUCCEEDED") {
        throw new ValidationError("Only SUCCEEDED payments can be refunded");
      }

      const now = new Date();
      const refunded = await stores.commercial.updatePayment(tenantCtx.tenant.id, payment.id, {
        status: "REFUNDED",
        refundedAt: now,
        refundReason: body.reason,
      });

      const { entitlement, revokedEnrolmentCount, revokedCertificateCount } =
        await stores.commercial.revokeEntitlementByPayment(
          tenantCtx.tenant.id,
          payment.id,
          `PAYMENT_REFUNDED: ${body.reason}`,
          now,
        );

      await stores.notifications.create({
        tenantId: tenantCtx.tenant.id,
        userId: payment.studentUserId,
        type: revokedCertificateCount > 0 ? "CERTIFICATE_REVOKED" : "PAYMENT_REFUNDED",
        title: `Payment Refunded: ${payment.packageName}`,
        body:
          revokedCertificateCount > 0
            ? `Entitlement and ${revokedCertificateCount} issued certificate(s) were revoked due to refund.`
            : "Your package entitlement has been revoked due to refund.",
        metadata: { paymentId: payment.id, revokedEnrolmentCount, revokedCertificateCount },
      });

      await stores.audit.append({
        tenantId: tenantCtx.tenant.id,
        actorUserId: request.auth!.userId,
        action: "payments.refunded",
        resourceType: "payment",
        resourceId: payment.id,
        metadata: {
          reason: body.reason,
          entitlementId: entitlement?.id ?? null,
          revokedEnrolmentCount,
          revokedCertificateCount,
        },
        ipAddress: request.ip,
      });

      return reply.send(
        ok({
          payment: toPaymentView(refunded),
          entitlementRevoked: Boolean(entitlement),
          revokedEnrolmentCount,
          revokedCertificateCount,
        }),
      );
    },
  );

  // --- Paystack Idempotent Webhook Handler ---

  app.register(async (webhookApp) => {
    webhookApp.addContentTypeParser(
      "application/json",
      { parseAs: "string" },
      (req, body, done) => {
        const raw = typeof body === "string" ? body : body.toString("utf8");
        (req as FastifyRequest & { rawBody?: string }).rawBody = raw;
        try {
          done(null, raw ? JSON.parse(raw) : {});
        } catch (err) {
          done(err as Error);
        }
      },
    );

    webhookApp.post("/webhooks/paystack", async (request, reply) => {
      const signature = request.headers["x-paystack-signature"];
      const rawBody =
        (request as FastifyRequest & { rawBody?: string }).rawBody ??
        JSON.stringify(request.body ?? {});

      if (
        typeof signature !== "string" ||
        !verifyHmacSha512Hex(rawBody, signature, env.PAYSTACK_WEBHOOK_SECRET)
      ) {
        throw new UnauthorizedError("Invalid Paystack webhook signature");
      }

      const parsed = paystackWebhookPayloadSchema.parse(request.body);
      const reference =
        parsed.data.reference ??
        parsed.data.transaction_reference ??
        parsed.data.transaction?.reference;

      const eventKey = `${parsed.event}:${String(parsed.data.id ?? reference ?? randomUUID())}`;
      const isFresh = await stores.commercial.recordWebhookEventOnce(
        "paystack",
        eventKey,
        parsed.event,
        parsed as unknown as Record<string, unknown>,
      );

      if (!isFresh) {
        return reply.send(ok({ processed: true, idempotentReplay: true, event: parsed.event }));
      }

      if (!reference) {
        return reply.send(ok({ processed: true, ignored: true, reason: "no_reference" }));
      }

      const payment = await stores.commercial.findPaymentByReference(reference);
      if (!payment) {
        return reply.send(ok({ processed: true, ignored: true, reason: "payment_not_found" }));
      }

      const now = new Date();

      if (parsed.event === "charge.success") {
        if (parsed.data.amount !== undefined && parsed.data.amount !== payment.amountKobo) {
          throw new ValidationError("Webhook amount does not match payment amount");
        }
        if (parsed.data.currency && parsed.data.currency.toUpperCase() !== "NGN") {
          throw new ValidationError("Webhook currency mismatch");
        }
        if (payment.status === "SUCCEEDED") {
          return reply.send(ok({ processed: true, idempotentReplay: true, event: parsed.event }));
        }

        const settled = await stores.commercial.updatePayment(payment.tenantId, payment.id, {
          status: "SUCCEEDED",
          approvedAt: now,
        });
        const { entitlement, enrolments } = await activatePaymentEntitlement(stores, settled, now);

        await stores.notifications.create({
          tenantId: payment.tenantId,
          userId: payment.studentUserId,
          type: "PAYMENT_APPROVED",
          title: `Payment Confirmed: ${settled.packageName}`,
          body: `Your Paystack payment (${reference}) succeeded and your courses are unlocked.`,
          metadata: { paymentId: payment.id, entitlementId: entitlement.id },
        });

        await stores.audit.append({
          tenantId: payment.tenantId,
          actorUserId: null,
          action: "payments.paystack_webhook_settled",
          resourceType: "payment",
          resourceId: payment.id,
          metadata: {
            reference,
            entitlementId: entitlement.id,
            expiresAt: entitlement.expiresAt.toISOString(),
            enrolmentCount: enrolments.length,
          },
          ipAddress: request.ip,
        });

        return reply.send(
          ok({
            processed: true,
            idempotentReplay: false,
            event: parsed.event,
            entitlementId: entitlement.id,
          }),
        );
      }

      if (
        parsed.event === "refund.processed" ||
        parsed.event === "charge.dispute.create" ||
        (parsed.event === "charge.dispute.resolve" && parsed.data.resolution !== "merchant-won")
      ) {
        const isChargeback = parsed.event.startsWith("charge.dispute");
        const nextStatus = isChargeback ? "CHARGEBACK" : "REFUNDED";
        const reason = isChargeback ? "PAYMENT_CHARGEBACK" : "PAYMENT_REFUNDED";

        await stores.commercial.updatePayment(payment.tenantId, payment.id, {
          status: nextStatus,
          refundedAt: now,
          refundReason: reason,
        });
        const { entitlement, revokedEnrolmentCount, revokedCertificateCount } =
          await stores.commercial.revokeEntitlementByPayment(
            payment.tenantId,
            payment.id,
            reason,
            now,
          );

        await stores.notifications.create({
          tenantId: payment.tenantId,
          userId: payment.studentUserId,
          type: revokedCertificateCount > 0 ? "CERTIFICATE_REVOKED" : "PAYMENT_REFUNDED",
          title: isChargeback
            ? `Chargeback Revocation: ${payment.packageName}`
            : `Refund Revocation: ${payment.packageName}`,
          body:
            revokedCertificateCount > 0
              ? `Access and ${revokedCertificateCount} certificate(s) revoked (${reason}).`
              : `Access revoked (${reason}).`,
          metadata: { paymentId: payment.id, reason, revokedCertificateCount },
        });

        await stores.audit.append({
          tenantId: payment.tenantId,
          actorUserId: null,
          action: isChargeback
            ? "payments.paystack_chargeback_revoked"
            : "payments.paystack_refund_revoked",
          resourceType: "payment",
          resourceId: payment.id,
          metadata: {
            reference,
            event: parsed.event,
            entitlementId: entitlement?.id ?? null,
            revokedEnrolmentCount,
            revokedCertificateCount,
          },
          ipAddress: request.ip,
        });

        return reply.send(
          ok({
            processed: true,
            idempotentReplay: false,
            event: parsed.event,
            entitlementRevoked: Boolean(entitlement),
            revokedEnrolmentCount,
            revokedCertificateCount,
          }),
        );
      }

      return reply.send(ok({ processed: true, ignored: true, event: parsed.event }));
    });
  });
}
