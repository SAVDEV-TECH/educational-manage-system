import { randomUUID } from "node:crypto";
import { ERROR_CODES } from "@edu/types";
import type { AppEnv } from "../core/env.js";
import { AppError } from "../core/errors.js";

const PAYSTACK_API_BASE = "https://api.paystack.co";

export function isLivePaystackConfigured(env: AppEnv): boolean {
  return (
    (env.PAYSTACK_SECRET_KEY.startsWith("sk_live_") ||
      env.PAYSTACK_SECRET_KEY.startsWith("sk_test_")) &&
    !env.PAYSTACK_SECRET_KEY.includes("placeholder")
  );
}

export interface InitializePaystackInput {
  email: string;
  amountKobo: number;
  reference: string;
  callbackUrl?: string;
  subaccountCode?: string | null;
  platformFeeKobo?: number;
  metadata?: Record<string, unknown>;
}

export interface InitializePaystackResult {
  authorizationUrl: string;
  accessCode: string;
  reference: string;
  mode: "live" | "local";
}

export async function initializePaystackTransaction(
  env: AppEnv,
  input: InitializePaystackInput,
): Promise<InitializePaystackResult> {
  if (!isLivePaystackConfigured(env)) {
    const accessCode = `ac_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
    return {
      authorizationUrl: `https://checkout.paystack.com/${accessCode}`,
      accessCode,
      reference: input.reference,
      mode: "local",
    };
  }

  const payload: Record<string, unknown> = {
    email: input.email,
    amount: input.amountKobo,
    currency: "NGN",
    reference: input.reference,
    ...(input.callbackUrl ? { callback_url: input.callbackUrl } : {}),
    ...(input.metadata ? { metadata: input.metadata } : {}),
  };

  if (input.subaccountCode) {
    payload.subaccount = input.subaccountCode;
    if (input.platformFeeKobo && input.platformFeeKobo > 0) {
      payload.transaction_charge = input.platformFeeKobo;
    }
  }

  const res = await fetch(`${PAYSTACK_API_BASE}/transaction/initialize`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const body = (await res.json().catch(() => null)) as {
    status?: boolean;
    message?: string;
    data?: { authorization_url?: string; access_code?: string; reference?: string };
  } | null;

  if (!res.ok || !body?.status || !body.data?.authorization_url || !body.data.access_code) {
    throw new AppError(
      502,
      ERROR_CODES.PAYMENT_PROVIDER_ERROR,
      body?.message ?? `Paystack initialization failed (HTTP ${res.status})`,
    );
  }

  return {
    authorizationUrl: body.data.authorization_url,
    accessCode: body.data.access_code,
    reference: body.data.reference ?? input.reference,
    mode: "live",
  };
}

export interface VerifyPaystackResult {
  verified: boolean;
  gatewayStatus: string;
  amountKobo: number | null;
  currency: string;
  mode: "live" | "local";
}

export async function verifyPaystackTransaction(
  env: AppEnv,
  reference: string,
): Promise<VerifyPaystackResult> {
  if (!isLivePaystackConfigured(env)) {
    if (env.APP_ENV === "production") {
      throw new AppError(
        503,
        ERROR_CODES.SERVICE_UNAVAILABLE,
        "Live Paystack secret key is not configured",
      );
    }
    return {
      verified: true,
      gatewayStatus: "success",
      amountKobo: null,
      currency: "NGN",
      mode: "local",
    };
  }

  const res = await fetch(
    `${PAYSTACK_API_BASE}/transaction/verify/${encodeURIComponent(reference)}`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}`,
      },
    },
  );

  const body = (await res.json().catch(() => null)) as {
    status?: boolean;
    message?: string;
    data?: { status?: string; amount?: number; currency?: string };
  } | null;

  if (!res.ok || !body?.status || !body.data) {
    throw new AppError(
      502,
      ERROR_CODES.PAYMENT_PROVIDER_ERROR,
      body?.message ?? `Paystack verification failed (HTTP ${res.status})`,
    );
  }

  return {
    verified: body.data.status === "success",
    gatewayStatus: body.data.status ?? "unknown",
    amountKobo: typeof body.data.amount === "number" ? body.data.amount : null,
    currency: (body.data.currency ?? "NGN").toUpperCase(),
    mode: "live",
  };
}
