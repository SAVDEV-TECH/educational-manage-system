import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@edu/ui", "@edu/types", "@edu/api-client"],
};

export default nextConfig;
