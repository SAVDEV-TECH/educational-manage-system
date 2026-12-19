import { z } from "zod";
import type { CourseStatus } from "./courses.js";

export const PACKAGE_ACCESS_MODES = ["ROLLING_DAYS", "FIXED_COHORT"] as const;
export type PackageAccessMode = (typeof PACKAGE_ACCESS_MODES)[number];

export const PAYMENT_METHODS = [
  "PAYSTACK",
  "OFFLINE_BANK_TRANSFER",
  "OFFLINE_CASH",
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const OFFLINE_PAYMENT_METHODS = [
  "OFFLINE_BANK_TRANSFER",
  "OFFLINE_CASH",
] as const;
export type OfflinePaymentMethod = (typeof OFFLINE_PAYMENT_METHODS)[number];

export const PAYMENT_STATUSES = [
  "PENDING",
  "MAKER_VERIFIED",
  "SUCCEEDED",
  "FAILED",
  "REJECTED",
  "REFUNDED",
  "CHARGEBACK",
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const ENTITLEMENT_STATUSES = ["ACTIVE", "EXPIRED", "REVOKED"] as const;
export type EntitlementStatus = (typeof ENTITLEMENT_STATUSES)[number];

export const ENROLMENT_STATUSES = ["ACTIVE", "EXPIRED", "REVOKED"] as const;
export type EnrolmentStatus = (typeof ENROLMENT_STATUSES)[number];

export const ALLOWED_RECEIPT_MIME_TYPES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
] as const;

export const MAX_RECEIPT_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

const safeHttpUrlSchema = z
  .string()
  .trim()
  .url("Enter a valid URL")
  .max(500)
  .refine(
    (value) => value.startsWith("https://") || value.startsWith("http://"),
    "Only http:// and https:// URLs are allowed",
  );

export const createPackageSchema = z
  .object({
    name: z.string().min(2).max(160).transform((v) => v.trim()),
    slug: z
      .string()
      .min(3)
      .max(80)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Lowercase alphanumeric and hyphens only"),
    description: z.string().max(2000).nullable().optional(),
    priceKobo: z.number().int().min(0).max(500_000_000),
    currency: z.literal("NGN").default("NGN"),
    accessMode: z.enum(PACKAGE_ACCESS_MODES).default("ROLLING_DAYS"),
    durationDays: z.number().int().min(1).max(3650).nullable().optional(),
    cohortStartAt: z.string().datetime().nullable().optional(),
    cohortEndAt: z.string().datetime().nullable().optional(),
    courseIds: z.array(z.string().uuid()).min(1),
    isActive: z.boolean().default(true),
  })
  .superRefine((val, ctx) => {
    if (val.accessMode === "ROLLING_DAYS") {
      if (!val.durationDays) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["durationDays"],
          message: "durationDays is required for ROLLING_DAYS packages",
        });
      }
    } else if (val.accessMode === "FIXED_COHORT") {
      if (!val.cohortStartAt || !val.cohortEndAt) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["cohortEndAt"],
          message: "cohortStartAt and cohortEndAt are required for FIXED_COHORT packages",
        });
      } else if (new Date(val.cohortEndAt).getTime() <= new Date(val.cohortStartAt).getTime()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["cohortEndAt"],
          message: "cohortEndAt must be after cohortStartAt",
        });
      }
    }
  });

export type CreatePackageInput = z.infer<typeof createPackageSchema>;

export const updatePackageSchema = z.object({
  name: z.string().min(2).max(160).transform((v) => v.trim()).optional(),
  description: z.string().max(2000).nullable().optional(),
  priceKobo: z.number().int().min(0).max(500_000_000).optional(),
  accessMode: z.enum(PACKAGE_ACCESS_MODES).optional(),
  durationDays: z.number().int().min(1).max(3650).nullable().optional(),
  cohortStartAt: z.string().datetime().nullable().optional(),
  cohortEndAt: z.string().datetime().nullable().optional(),
  courseIds: z.array(z.string().uuid()).min(1).optional(),
  isActive: z.boolean().optional(),
});

export type UpdatePackageInput = z.infer<typeof updatePackageSchema>;

export const initiatePaystackCheckoutSchema = z.object({
  packageId: z.string().uuid(),
  studentUserId: z.string().uuid().optional(),
  callbackUrl: safeHttpUrlSchema.optional(),
});

export type InitiatePaystackCheckoutInput = z.infer<typeof initiatePaystackCheckoutSchema>;

export const createReceiptUploadIntentSchema = z.object({
  fileName: z
    .string()
    .min(1)
    .max(255)
    .transform((v) => v.trim())
    .refine(
      (v) => !v.includes("..") && !v.includes("/") && !v.includes("\\"),
      "File name must not contain path separators",
    ),
  mimeType: z.enum(ALLOWED_RECEIPT_MIME_TYPES),
  sizeBytes: z.number().int().min(1).max(MAX_RECEIPT_SIZE_BYTES),
});

export type CreateReceiptUploadIntentInput = z.infer<typeof createReceiptUploadIntentSchema>;

export const submitOfflinePaymentSchema = z.object({
  packageId: z.string().uuid(),
  studentUserId: z.string().uuid().optional(),
  method: z.enum(OFFLINE_PAYMENT_METHODS).default("OFFLINE_BANK_TRANSFER"),
  externalReference: z.string().min(3).max(120).transform((v) => v.trim()),
  receiptStorageKey: z.string().trim().min(8).max(500).nullable().optional(),
  notes: z.string().max(1000).transform((v) => v.trim()).nullable().optional(),
});

export type SubmitOfflinePaymentInput = z.infer<typeof submitOfflinePaymentSchema>;

export const approveOfflinePaymentSchema = z.object({
  notes: z.string().max(1000).transform((v) => v.trim()).optional(),
});

export type ApproveOfflinePaymentInput = z.infer<typeof approveOfflinePaymentSchema>;

export const rejectOfflinePaymentSchema = z.object({
  reason: z.string().min(3).max(500).transform((v) => v.trim()),
});

export type RejectOfflinePaymentInput = z.infer<typeof rejectOfflinePaymentSchema>;

export const refundPaymentSchema = z.object({
  reason: z.string().min(3).max(500).transform((v) => v.trim()),
});

export type RefundPaymentInput = z.infer<typeof refundPaymentSchema>;

export const paymentListQuerySchema = z.object({
  status: z.enum(PAYMENT_STATUSES).optional(),
  method: z.enum(PAYMENT_METHODS).optional(),
  studentUserId: z.string().uuid().optional(),
});

export type PaymentListQueryInput = z.infer<typeof paymentListQuerySchema>;

export const entitlementListQuerySchema = z.object({
  status: z.enum(ENTITLEMENT_STATUSES).optional(),
  userId: z.string().uuid().optional(),
});

export type EntitlementListQueryInput = z.infer<typeof entitlementListQuerySchema>;

export interface PackageCourseSummary {
  id: string;
  title: string;
  slug: string;
  status: CourseStatus;
}

export interface LearningPackageView {
  id: string;
  tenantId: string;
  name: string;
  slug: string;
  description: string | null;
  priceKobo: number;
  currency: "NGN";
  accessMode: PackageAccessMode;
  durationDays: number | null;
  cohortStartAt: string | null;
  cohortEndAt: string | null;
  isActive: boolean;
  courseIds: string[];
  courses: PackageCourseSummary[];
  createdAt: string;
  updatedAt: string;
}

export interface PaymentView {
  id: string;
  tenantId: string;
  packageId: string;
  packageName: string;
  studentUserId: string;
  studentEmail: string;
  studentFullName: string;
  submittedByUserId: string;
  method: PaymentMethod;
  status: PaymentStatus;
  amountKobo: number;
  platformFeeKobo: number;
  institutionNetKobo: number;
  currency: "NGN";
  reference: string;
  externalReference: string | null;
  paystackSubaccountCode: string | null;
  receiptStorageKey: string | null;
  notes: string | null;
  makerUserId: string | null;
  makerVerifiedAt: string | null;
  approvedByUserId: string | null;
  approvedAt: string | null;
  rejectedReason: string | null;
  refundedAt: string | null;
  refundReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PaystackCheckoutView {
  payment: PaymentView;
  authorizationUrl: string;
  accessCode: string;
  reference: string;
  split: {
    subaccountCode: string | null;
    platformFeeKobo: number;
    institutionNetKobo: number;
  };
}

export interface ReceiptUploadIntentView {
  uploadId: string;
  provider: "CLOUDFLARE_R2";
  storageKey: string;
  uploadUrl: string;
  method: "PUT";
  expiresAt: string;
  maxSizeBytes: number;
}

export interface EntitlementView {
  id: string;
  tenantId: string;
  userId: string;
  userEmail: string;
  userFullName: string;
  packageId: string;
  packageName: string;
  status: EntitlementStatus;
  startsAt: string;
  expiresAt: string;
  lastPaymentId: string | null;
  revokedAt: string | null;
  revokedReason: string | null;
  courseIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface CourseEnrolmentView {
  id: string;
  tenantId: string;
  userId: string;
  courseId: string;
  courseTitle: string;
  courseSlug: string;
  entitlementId: string;
  status: EnrolmentStatus;
  enrolledAt: string;
  expiresAt: string;
  revokedAt: string | null;
}

export interface EntitlementSweepResultView {
  expiredEntitlementCount: number;
  expiredEnrolmentCount: number;
  sweptAt: string;
}
