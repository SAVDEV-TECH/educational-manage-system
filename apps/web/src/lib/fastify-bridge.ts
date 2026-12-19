import { getServerlessApp } from "@edu/server";

type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "OPTIONS" | "HEAD";

const NO_BODY_STATUSES = new Set([204, 205, 304]);

export async function forwardToFastify(
  request: Request,
  pathOverride?: string,
): Promise<Response> {
  const app = await getServerlessApp();
  const url = new URL(request.url);
  const targetUrl = pathOverride ?? `${url.pathname}${url.search}`;

  const headers: Record<string, string> = {};
  request.headers.forEach((value, key) => {
    if (key.toLowerCase() === "content-length") return;
    headers[key] = value;
  });

  const forwardedFor = request.headers.get("x-forwarded-for");
  const remoteAddress = forwardedFor?.split(",")[0]?.trim() || "127.0.0.1";

  let payload: Buffer | undefined;
  if (request.method !== "GET" && request.method !== "HEAD") {
    const rawBytes = await request.arrayBuffer();
    if (rawBytes.byteLength > 0) {
      payload = Buffer.from(rawBytes);
    }
  }

  const injected = await app.inject({
    method: request.method as HttpMethod,
    url: targetUrl,
    headers,
    remoteAddress,
    ...(payload ? { payload } : {}),
  });

  const responseHeaders = new Headers();
  for (const [key, value] of Object.entries(injected.headers)) {
    const lower = key.toLowerCase();
    if (lower === "transfer-encoding" || lower === "content-length") {
      continue;
    }
    if (Array.isArray(value)) {
      for (const entry of value) {
        responseHeaders.append(key, String(entry));
      }
    } else if (value !== undefined) {
      responseHeaders.set(key, String(value));
    }
  }

  if (NO_BODY_STATUSES.has(injected.statusCode)) {
    return new Response(null, {
      status: injected.statusCode,
      headers: responseHeaders,
    });
  }

  return new Response(new Uint8Array(injected.rawPayload), {
    status: injected.statusCode,
    headers: responseHeaders,
  });
}
