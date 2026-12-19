import { EduApiClient } from "@edu/api-client";

export const apiBaseUrl =
  process.env.NEXT_PUBLIC_API_URL || "/api/v1";

export function createApiClient(tenantSlug?: string): EduApiClient {
  return new EduApiClient({
    baseUrl: apiBaseUrl,
    ...(tenantSlug ? { getTenantSlug: () => tenantSlug } : {}),
  });
}
