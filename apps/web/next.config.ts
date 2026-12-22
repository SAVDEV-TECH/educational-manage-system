import path from "node:path";
import type { NextConfig } from "next";

const monorepoRoot = path.resolve(import.meta.dirname, "../..");

const nextConfig: NextConfig = {
  transpilePackages: ["@edu/ui", "@edu/types", "@edu/api-client"],
  serverExternalPackages: [
    "@edu/server",
    "@prisma/client",
    "prisma",
    "fastify",
    "@fastify/cookie",
    "@fastify/cors",
    "@fastify/rate-limit",
  ],
  outputFileTracingRoot: monorepoRoot,
  outputFileTracingIncludes: {
    "/api/**": [
      "../../node_modules/.pnpm/@prisma+client@*/node_modules/.prisma/client/**/*",
      "../../server/prisma/schema.prisma",
    ],
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
};

export default nextConfig;
