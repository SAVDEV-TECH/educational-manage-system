import type { FastifyInstance } from "fastify";
import {
  PERMISSIONS,
  type CourseAnalyticsRowView,
  type TenantAnalyticsOverviewView,
} from "@edu/types";
import { ok } from "../../core/envelope.js";
import { requireAnyPermission } from "../../core/rbac.js";
import type { PlatformStores } from "../../repositories/contracts.js";

export function registerAnalyticsRoutes(
  app: FastifyInstance,
  stores: PlatformStores,
  resolveTenant: (req: never) => Promise<void>,
) {
  app.get(
    "/analytics/overview",
    {
      preHandler: [
        resolveTenant as never,
        requireAnyPermission([PERMISSIONS.AUDIT_TENANT_READ, PERMISSIONS.PAYMENTS_READ]),
      ],
    },
    async (request, reply) => {
      const tenantId = request.tenantCtx!.tenant.id;
      const nowMs = Date.now();

      const [
        payments,
        entitlements,
        enrolments,
        progressRows,
        courses,
        assessments,
        attempts,
        certificates,
      ] = await Promise.all([
        stores.commercial.listPaymentsForTenant(tenantId),
        stores.commercial.listEntitlementsForTenant(tenantId),
        stores.commercial.listEnrolmentsForTenant(tenantId),
        stores.learning.listProgressForTenant(tenantId),
        stores.courses.listAllForTenant(tenantId),
        stores.assessments.listAssessmentsForTenant(tenantId),
        stores.assessments.listAttemptsForTenant(tenantId),
        stores.assessments.listCertificatesForTenant(tenantId),
      ]);

      const succeededPayments = payments.filter((p) => p.status === "SUCCEEDED");
      const grossRevenueKobo = succeededPayments.reduce((s, p) => s + p.amountKobo, 0);
      const platformFeesKobo = succeededPayments.reduce((s, p) => s + p.platformFeeKobo, 0);
      const institutionNetKobo = succeededPayments.reduce((s, p) => s + p.institutionNetKobo, 0);

      const activeEntitlements = entitlements.filter(
        (e) => e.status === "ACTIVE" && e.expiresAt.getTime() > nowMs,
      );
      const activeLearnerIds = new Set(activeEntitlements.map((e) => e.userId));
      const completedProgress = progressRows.filter((p) => p.status === "COMPLETED");
      const totalWatchedSeconds = progressRows.reduce((s, p) => s + p.watchedSeconds, 0);

      const gradedAttempts = attempts.filter((a) => a.status === "GRADED");
      const passedAttempts = gradedAttempts.filter((a) => a.passed);
      const passRatePercent =
        gradedAttempts.length > 0
          ? Math.round((passedAttempts.length / gradedAttempts.length) * 100)
          : 0;

      const courseRows: CourseAnalyticsRowView[] = courses.map((course) => {
        const enrolledUsers = new Set(
          enrolments
            .filter(
              (e) =>
                e.courseId === course.id &&
                e.status === "ACTIVE" &&
                e.expiresAt.getTime() > nowMs,
            )
            .map((e) => e.userId),
        );
        const lessonCount = course.lessonCount ?? 0;
        let avgCompletionPercent = 0;
        if (enrolledUsers.size > 0 && lessonCount > 0) {
          let totalPct = 0;
          for (const uid of enrolledUsers) {
            const done = completedProgress.filter(
              (p) => p.courseId === course.id && p.userId === uid,
            ).length;
            totalPct += Math.min(100, Math.round((done / lessonCount) * 100));
          }
          avgCompletionPercent = Math.round(totalPct / enrolledUsers.size);
        }

        return {
          courseId: course.id,
          title: course.title,
          slug: course.slug,
          status: course.status,
          enrolledCount: enrolledUsers.size,
          avgCompletionPercent,
          assessmentCount: assessments.filter((a) => a.courseId === course.id).length,
          certificatesIssued: certificates.filter(
            (c) => c.courseId === course.id && c.status === "ISSUED",
          ).length,
        };
      });

      const overview: TenantAnalyticsOverviewView = {
        revenue: {
          grossRevenueKobo,
          platformFeesKobo,
          institutionNetKobo,
          succeededPaymentCount: succeededPayments.length,
          pendingOfflineCount: payments.filter(
            (p) => p.status === "PENDING" || p.status === "MAKER_VERIFIED",
          ).length,
          refundedCount: payments.filter((p) => p.status === "REFUNDED").length,
          chargebackCount: payments.filter((p) => p.status === "CHARGEBACK").length,
        },
        engagement: {
          activeLearners: activeLearnerIds.size,
          activeEntitlements: activeEntitlements.length,
          totalEnrolments: enrolments.length,
          lessonsCompleted: completedProgress.length,
          totalWatchMinutes: Math.round(totalWatchedSeconds / 60),
          certificatesIssued: certificates.filter((c) => c.status === "ISSUED").length,
          certificatesRevoked: certificates.filter((c) => c.status === "REVOKED").length,
        },
        assessments: {
          totalAssessments: assessments.length,
          totalAttempts: attempts.length,
          gradedAttempts: gradedAttempts.length,
          pendingGradingCount: attempts.filter((a) => a.status === "SUBMITTED_PENDING_GRADE")
            .length,
          passRatePercent,
        },
        courses: courseRows,
      };

      return reply.send(ok(overview));
    },
  );
}
