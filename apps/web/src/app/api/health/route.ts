import { forwardToFastify } from "@/lib/fastify-bridge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  return forwardToFastify(request, "/health");
}
