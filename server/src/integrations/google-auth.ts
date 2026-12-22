import { createPublicKey, verify as cryptoVerify, type JsonWebKey } from "node:crypto";
import { UnauthorizedError } from "../core/errors.js";

const GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";
const GOOGLE_ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);

export interface VerifiedGoogleIdentity {
  sub: string;
  email: string;
  emailVerified: boolean;
  fullName: string;
  picture?: string | null;
}

export type GoogleIdTokenVerifier = (
  idToken: string,
  expectedClientId: string,
) => Promise<VerifiedGoogleIdentity>;

interface GoogleJwk extends JsonWebKey {
  kid?: string;
  alg?: string;
  use?: string;
}

interface JwksCache {
  keys: GoogleJwk[];
  expiresAtMs: number;
}

let cachedJwks: JwksCache | null = null;

function base64UrlDecodeToBuffer(segment: string): Buffer {
  const padded = segment.replace(/-/g, "+").replace(/_/g, "/");
  const mod = padded.length % 4;
  const suffix = mod === 0 ? "" : "=".repeat(4 - mod);
  return Buffer.from(padded + suffix, "base64");
}

function parseMaxAgeSeconds(cacheControl: string | null): number {
  if (!cacheControl) return 3600;
  const match = cacheControl.match(/max-age=(\d+)/i);
  if (!match?.[1]) return 3600;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed > 60 ? parsed : 3600;
}

async function fetchGoogleJwks(forceRefresh = false): Promise<GoogleJwk[]> {
  const now = Date.now();
  if (!forceRefresh && cachedJwks && cachedJwks.expiresAtMs > now) {
    return cachedJwks.keys;
  }

  const res = await fetch(GOOGLE_JWKS_URL, { method: "GET" });
  if (!res.ok) {
    throw new UnauthorizedError("Unable to fetch Google signing keys");
  }

  const body = (await res.json()) as { keys?: GoogleJwk[] };
  const keys = Array.isArray(body.keys) ? body.keys : [];
  const ttlSeconds = parseMaxAgeSeconds(res.headers.get("cache-control"));
  cachedJwks = { keys, expiresAtMs: now + ttlSeconds * 1000 };
  return keys;
}

/**
 * Cryptographically verifies a Google ID Token (RS256 JWT) against a supplied set of JWKs
 * (used directly by both live Google JWKS verification and offline unit/integration tests).
 */
export function verifyGoogleIdTokenWithKeys(
  idToken: string,
  expectedClientId: string,
  jwks: GoogleJwk[],
  nowSeconds = Math.floor(Date.now() / 1000),
): VerifiedGoogleIdentity {
  const parts = idToken.split(".");
  if (parts.length !== 3) {
    throw new UnauthorizedError("Malformed Google ID token");
  }

  const [headerSeg, payloadSeg, sigSeg] = parts as [string, string, string];
  let header: { alg?: string; kid?: string };
  let payload: {
    iss?: string;
    aud?: string | string[];
    exp?: number;
    nbf?: number;
    sub?: string;
    email?: string;
    email_verified?: boolean | string;
    name?: string;
    given_name?: string;
    family_name?: string;
    picture?: string;
  };

  try {
    header = JSON.parse(base64UrlDecodeToBuffer(headerSeg).toString("utf8"));
    payload = JSON.parse(base64UrlDecodeToBuffer(payloadSeg).toString("utf8"));
  } catch {
    throw new UnauthorizedError("Invalid Google ID token encoding");
  }

  if (header.alg !== "RS256" || !header.kid) {
    throw new UnauthorizedError("Unsupported Google ID token algorithm");
  }

  const matchedKey = jwks.find((k) => k.kid === header.kid);
  if (!matchedKey) {
    throw new UnauthorizedError("Google signing key not found for token");
  }

  const publicKey = createPublicKey({ key: matchedKey, format: "jwk" });
  const signedData = Buffer.from(`${headerSeg}.${payloadSeg}`, "utf8");
  const signature = base64UrlDecodeToBuffer(sigSeg);

  const validSig = cryptoVerify("RSA-SHA256", signedData, publicKey, signature);
  if (!validSig) {
    throw new UnauthorizedError("Invalid Google ID token signature");
  }

  if (!payload.iss || !GOOGLE_ISSUERS.has(payload.iss)) {
    throw new UnauthorizedError("Invalid Google ID token issuer");
  }

  const audMatch = Array.isArray(payload.aud)
    ? payload.aud.includes(expectedClientId)
    : payload.aud === expectedClientId;
  if (!audMatch) {
    throw new UnauthorizedError("Google ID token audience mismatch");
  }

  if (!payload.exp || payload.exp <= nowSeconds) {
    throw new UnauthorizedError("Google ID token has expired");
  }
  if (payload.nbf && payload.nbf > nowSeconds + 60) {
    throw new UnauthorizedError("Google ID token is not yet valid");
  }

  const email = payload.email?.trim().toLowerCase();
  const emailVerified = payload.email_verified === true || payload.email_verified === "true";
  if (!payload.sub || !email) {
    throw new UnauthorizedError("Google ID token is missing required account claims");
  }
  if (!emailVerified) {
    throw new UnauthorizedError("Google account email address must be verified");
  }

  const fallbackName = [payload.given_name, payload.family_name].filter(Boolean).join(" ").trim();
  const fullName =
    (payload.name?.trim() || fallbackName || email.split("@")[0] || "Google User").slice(0, 120);

  return {
    sub: payload.sub,
    email,
    emailVerified: true,
    fullName,
    picture: payload.picture ?? null,
  };
}

/**
 * Verifies a Google Identity Services (Button / One Tap) JWT credential against live Google JWKS,
 * automatically refreshing cached keys once if Google rotated its signing key.
 */
export async function verifyGoogleIdToken(
  idToken: string,
  expectedClientId: string,
): Promise<VerifiedGoogleIdentity> {
  const jwks = await fetchGoogleJwks(false);
  try {
    return verifyGoogleIdTokenWithKeys(idToken, expectedClientId, jwks);
  } catch (err) {
    if (err instanceof UnauthorizedError && err.message.includes("signing key not found")) {
      const refreshed = await fetchGoogleJwks(true);
      return verifyGoogleIdTokenWithKeys(idToken, expectedClientId, refreshed);
    }
    throw err;
  }
}

export function isGoogleAuthConfigured(clientId: string): boolean {
  const trimmed = clientId.trim();
  return Boolean(trimmed) && !trimmed.includes("placeholder");
}
