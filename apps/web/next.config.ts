import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Workspace packages ship TypeScript source; let Next compile them.
  transpilePackages: ["@meme-guard/shared-types", "@meme-guard/core", "@meme-guard/db", "@meme-guard/providers", "@meme-guard/trading"],
  // Node-only server packages: logger, Postgres driver, Redis client.
  serverExternalPackages: ["pino", "postgres", "ioredis", "web-push"],
  poweredByHeader: false,
  allowedDevOrigins: ['172.20.10.2'],
};

export default nextConfig;
