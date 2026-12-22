import type { AppEnv } from "../core/env.js";

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
  tag?: string;
}

export interface SentEmailRecord extends EmailMessage {
  id: string;
  provider: "resend" | "local";
  delivered: boolean;
  sentAt: string;
  error?: string;
}

export interface EmailService {
  send(message: EmailMessage): Promise<SentEmailRecord>;
  getSentMessages(): SentEmailRecord[];
}

export function isLiveResendConfigured(env: AppEnv): boolean {
  return Boolean(env.RESEND_API_KEY) && !env.RESEND_API_KEY.includes("placeholder");
}

export function createEmailService(env: AppEnv): EmailService {
  const sent: SentEmailRecord[] = [];
  const record = (entry: SentEmailRecord) => {
    sent.unshift(entry);
    if (sent.length > 200) {
      sent.length = 200;
    }
    return entry;
  };

  return {
    async send(message: EmailMessage): Promise<SentEmailRecord> {
      const sentAt = new Date().toISOString();

      if (!isLiveResendConfigured(env)) {
        return record({
          ...message,
          id: `local_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          provider: "local",
          delivered: true,
          sentAt,
        });
      }

      try {
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${env.RESEND_API_KEY}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: env.EMAIL_FROM,
            to: [message.to],
            subject: message.subject,
            text: message.text,
            html: message.html,
          }),
        });

        const data = (await res.json().catch(() => null)) as { id?: string; message?: string } | null;
        if (!res.ok) {
          return record({
            ...message,
            id: `err_${Date.now()}`,
            provider: "resend",
            delivered: false,
            sentAt,
            error: data?.message ?? `HTTP ${res.status}`,
          });
        }

        return record({
          ...message,
          id: data?.id ?? `resend_${Date.now()}`,
          provider: "resend",
          delivered: true,
          sentAt,
        });
      } catch (err) {
        return record({
          ...message,
          id: `err_${Date.now()}`,
          provider: "resend",
          delivered: false,
          sentAt,
          error: err instanceof Error ? err.message : "Email dispatch failed",
        });
      }
    },

    getSentMessages(): SentEmailRecord[] {
      return [...sent];
    },
  };
}

function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export async function sendInvitationEmail(
  emailService: EmailService,
  env: AppEnv,
  params: { to: string; tenantName: string; roles: string[]; token: string },
) {
  const inviteUrl = `${env.APP_BASE_URL.replace(/\/$/, "")}/invite/${encodeURIComponent(params.token)}`;
  const roleLabel = params.roles.join(", ");
  return emailService.send({
    to: params.to,
    subject: `You're invited to join ${params.tenantName}`,
    tag: "invitation",
    text: `You have been invited to join ${params.tenantName} as ${roleLabel}.\n\nAccept your invitation: ${inviteUrl}\n`,
    html: `<p>You have been invited to join <strong>${escapeHtml(params.tenantName)}</strong> as <strong>${escapeHtml(roleLabel)}</strong>.</p><p><a href="${inviteUrl}">Accept Invitation</a></p>`,
  });
}

export async function sendPasswordResetEmail(
  emailService: EmailService,
  env: AppEnv,
  params: { to: string; fullName: string; token: string },
) {
  const resetUrl = `${env.APP_BASE_URL.replace(/\/$/, "")}/reset-password?token=${encodeURIComponent(params.token)}`;
  return emailService.send({
    to: params.to,
    subject: "Reset your password",
    tag: "password_reset",
    text: `Hi ${params.fullName},\n\nReset your password using this one-time link (valid for 1 hour): ${resetUrl}\n\nIf you did not request this, you can safely ignore this email.`,
    html: `<p>Hi ${escapeHtml(params.fullName)},</p><p>Reset your password using this one-time link (valid for 1 hour):</p><p><a href="${resetUrl}">Reset Password</a></p>`,
  });
}
