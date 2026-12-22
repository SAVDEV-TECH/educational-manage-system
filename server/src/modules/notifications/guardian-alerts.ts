import type { NotificationType } from "@edu/types";
import type { AppEnv } from "../../core/env.js";
import type { EmailService } from "../../integrations/email.js";
import type { PlatformStores } from "../../repositories/contracts.js";

function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export interface GuardianAlertInput {
  tenantId: string;
  tenantName: string;
  tenantSlug: string;
  childUserId: string;
  childFullName: string;
  type: NotificationType;
  title: string;
  body: string;
  metadata?: Record<string, unknown>;
}

/**
 * Dispatches in-app notifications (and optional transactional emails when configured)
 * to all ACTIVE linked parents/guardians for a learner within the tenant.
 */
export async function notifyLinkedGuardians(
  stores: PlatformStores,
  emailService: EmailService | undefined,
  env: AppEnv | undefined,
  input: GuardianAlertInput,
): Promise<number> {
  const links = await stores.tenants.listGuardianLinksForTenant(input.tenantId);
  const activeGuardians = links.filter(
    (l) => l.childUserId === input.childUserId && l.status === "ACTIVE",
  );
  if (activeGuardians.length === 0) {
    return 0;
  }

  const seenGuardianIds = new Set<string>();
  const portalUrl = env
    ? `${env.APP_BASE_URL.replace(/\/$/, "")}/t/${encodeURIComponent(input.tenantSlug)}/guardian`
    : null;

  let notified = 0;
  for (const link of activeGuardians) {
    if (seenGuardianIds.has(link.guardianUserId)) continue;
    seenGuardianIds.add(link.guardianUserId);

    await stores.notifications.create({
      tenantId: input.tenantId,
      userId: link.guardianUserId,
      type: input.type,
      title: input.title,
      body: input.body,
      metadata: {
        ...(input.metadata ?? {}),
        forGuardian: true,
        childUserId: input.childUserId,
        childFullName: input.childFullName,
      },
    });

    if (emailService && link.guardianEmail) {
      try {
        await emailService.send({
          to: link.guardianEmail,
          subject: `[${input.tenantName}] ${input.title}`,
          tag: "guardian_alert",
          text: [
            `Hi ${link.guardianFullName},`,
            "",
            input.body,
            portalUrl ? `\nView full progress in the Guardian Portal: ${portalUrl}` : "",
          ]
            .filter(Boolean)
            .join("\n"),
          html: `<p>Hi ${escapeHtml(link.guardianFullName)},</p><p>${escapeHtml(input.body)}</p>${
            portalUrl
              ? `<p><a href="${escapeHtml(portalUrl)}">Open Guardian Portal</a></p>`
              : ""
          }`,
        });
      } catch {
        // Never fail student/teacher workflows due to email delivery hiccups.
      }
    }

    notified += 1;
  }

  return notified;
}
