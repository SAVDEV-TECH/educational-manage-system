import { createHash, createHmac } from "node:crypto";
import { ERROR_CODES } from "@edu/types";
import type { AppEnv } from "../core/env.js";
import { AppError } from "../core/errors.js";

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function hmacSha256(key: string | Buffer, data: string): Buffer {
  return createHmac("sha256", key).update(data, "utf8").digest();
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function formatAmzDates(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, "");
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
}

export function isLiveR2Configured(env: AppEnv): boolean {
  return (
    Boolean(env.R2_ACCOUNT_ID) &&
    env.R2_ACCOUNT_ID !== "local-r2" &&
    env.R2_ACCOUNT_ID !== "placeholder" &&
    Boolean(env.R2_ACCESS_KEY_ID) &&
    env.R2_ACCESS_KEY_ID !== "placeholder" &&
    Boolean(env.R2_SECRET_ACCESS_KEY) &&
    env.R2_SECRET_ACCESS_KEY !== "placeholder"
  );
}

export function isLiveStreamConfigured(env: AppEnv): boolean {
  return (
    Boolean(env.CLOUDFLARE_STREAM_ACCOUNT_ID) &&
    env.CLOUDFLARE_STREAM_ACCOUNT_ID !== "local-stream" &&
    env.CLOUDFLARE_STREAM_ACCOUNT_ID !== "placeholder" &&
    Boolean(env.CLOUDFLARE_STREAM_API_TOKEN) &&
    env.CLOUDFLARE_STREAM_API_TOKEN !== "placeholder"
  );
}

/**
 * Generates an S3-compatible AWS Signature Version 4 presigned URL for Cloudflare R2
 * with zero external SDK dependencies.
 */
export function presignR2Url(params: {
  accountId: string;
  bucketName: string;
  accessKeyId: string;
  secretAccessKey: string;
  method: "GET" | "PUT";
  storageKey: string;
  expiresInSeconds: number;
  now?: Date;
}): string {
  const now = params.now ?? new Date();
  const { amzDate, dateStamp } = formatAmzDates(now);
  const region = "auto";
  const service = "s3";
  const host = `${params.accountId}.r2.cloudflarestorage.com`;
  const encodedKey = params.storageKey
    .split("/")
    .map((segment) => encodeRfc3986(segment))
    .join("/");
  const canonicalUri = `/${encodeRfc3986(params.bucketName)}/${encodedKey}`;
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;

  const queryEntries: Array<[string, string]> = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", `${params.accessKeyId}/${credentialScope}`],
    ["X-Amz-Date", amzDate],
    ["X-Amz-Expires", String(Math.max(1, Math.min(604_800, Math.floor(params.expiresInSeconds))))],
    ["X-Amz-SignedHeaders", "host"],
  ];

  const canonicalQueryString = queryEntries
    .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
    .sort()
    .join("&");

  const canonicalHeaders = `host:${host}\n`;
  const signedHeaders = "host";
  const payloadHash = "UNSIGNED-PAYLOAD";

  const canonicalRequest = [
    params.method,
    canonicalUri,
    canonicalQueryString,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmacSha256(`AWS4${params.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = createHmac("sha256", kSigning).update(stringToSign, "utf8").digest("hex");

  return `https://${host}${canonicalUri}?${canonicalQueryString}&X-Amz-Signature=${signature}`;
}

export function createR2UploadUrl(
  env: AppEnv | undefined,
  storageKey: string,
  expiresInSeconds = 15 * 60,
): string {
  if (env && isLiveR2Configured(env)) {
    return presignR2Url({
      accountId: env.R2_ACCOUNT_ID,
      bucketName: env.R2_BUCKET_NAME,
      accessKeyId: env.R2_ACCESS_KEY_ID,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY,
      method: "PUT",
      storageKey,
      expiresInSeconds,
    });
  }
  const account = env?.R2_ACCOUNT_ID ?? "local-r2";
  const bucket = env?.R2_BUCKET_NAME ?? "edu-platform-local";
  return `https://${account}.r2.cloudflarestorage.com/${bucket}/${storageKey}`;
}

export function createR2DownloadUrl(
  env: AppEnv,
  storageKey: string,
  fallbackSignedToken: string,
  expiresInSeconds = 15 * 60,
): string {
  if (isLiveR2Configured(env)) {
    return presignR2Url({
      accountId: env.R2_ACCOUNT_ID,
      bucketName: env.R2_BUCKET_NAME,
      accessKeyId: env.R2_ACCESS_KEY_ID,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY,
      method: "GET",
      storageKey,
      expiresInSeconds,
    });
  }
  return `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${env.R2_BUCKET_NAME}/${storageKey}?token=${fallbackSignedToken}`;
}

export async function createStreamDirectUpload(
  env: AppEnv | undefined,
  options: { uploadId: string; tenantId: string; courseId: string; fileName: string },
): Promise<{ uploadUrl: string; uid: string; mode: "live" | "local" }> {
  if (!env || !isLiveStreamConfigured(env)) {
    const streamAccount = env?.CLOUDFLARE_STREAM_ACCOUNT_ID ?? "local-stream";
    return {
      uploadUrl: `https://upload.videodelivery.net/${streamAccount}/direct/${options.uploadId}`,
      uid: options.uploadId,
      mode: "local",
    };
  }

  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_STREAM_ACCOUNT_ID}/stream/direct_upload`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.CLOUDFLARE_STREAM_API_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        maxDurationSeconds: 14_400,
        requireSignedURLs: true,
        meta: {
          tenantId: options.tenantId,
          courseId: options.courseId,
          name: options.fileName,
        },
      }),
    },
  );

  const body = (await res.json().catch(() => null)) as {
    success?: boolean;
    errors?: Array<{ message?: string }>;
    result?: { uploadURL?: string; uid?: string };
  } | null;

  if (!res.ok || !body?.success || !body.result?.uploadURL || !body.result.uid) {
    throw new AppError(
      502,
      ERROR_CODES.MEDIA_PROVIDER_ERROR,
      body?.errors?.[0]?.message ?? `Cloudflare Stream direct upload failed (HTTP ${res.status})`,
    );
  }

  return {
    uploadUrl: body.result.uploadURL,
    uid: body.result.uid,
    mode: "live",
  };
}

export async function createStreamSignedPlayback(
  env: AppEnv,
  streamVideoUid: string,
  fallbackSignedToken: string,
  ttlSeconds = 15 * 60,
): Promise<{ playbackUrl: string; token: string; mode: "live" | "local" }> {
  if (!isLiveStreamConfigured(env)) {
    return {
      playbackUrl: `https://videodelivery.net/${streamVideoUid}/manifest/video.m3u8?token=${fallbackSignedToken}`,
      token: fallbackSignedToken,
      mode: "local",
    };
  }

  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_STREAM_ACCOUNT_ID}/stream/${encodeURIComponent(streamVideoUid)}/token`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.CLOUDFLARE_STREAM_API_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ exp, downloadable: false }),
    },
  );

  const body = (await res.json().catch(() => null)) as {
    success?: boolean;
    result?: { token?: string };
  } | null;

  if (!res.ok || !body?.success || !body.result?.token) {
    throw new AppError(
      502,
      ERROR_CODES.MEDIA_PROVIDER_ERROR,
      `Failed to generate Cloudflare Stream playback token (HTTP ${res.status})`,
    );
  }

  return {
    playbackUrl: `https://customer-${env.CLOUDFLARE_STREAM_ACCOUNT_ID}.cloudflarestream.com/${body.result.token}/manifest/video.m3u8`,
    token: body.result.token,
    mode: "live",
  };
}
