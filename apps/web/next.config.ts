import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Workspace packages ship TypeScript source; let Next compile them.
  transpilePackages: ["@meme-guard/shared-types", "@meme-guard/core", "@meme-guard/db", "@meme-guard/providers", "@meme-guard/trading"],
  // Node-only server packages: logger, Postgres driver, Redis client.
  serverExternalPackages: ["pino", "postgres", "ioredis", "web-push"],
  poweredByHeader: false,
};

export default nextConfig;


// Set up this app on Neon.
// 1. `npm i -g neon@latest`. If that fails, use `npx neon@latest` in place of `neon`.
//    If a neon command opens a browser sign-in, tell me to finish it there. If that times out or fails, ask me to run `neon login`, then retry.
// 2. In the project root:
//    neon init -y --org-id org-dawn-frog-35180408 --project-id lingering-pine-12331898 --branch production --services postgres
// 3. `neon deploy`. It provisions the services in neon.ts and pulls their env vars into `.env.local` (or `.env` if it exists).
// 4. Wire each service into the app's code using those env vars. Consult the installed Neon agent skills for best practices, e.g., what database driver to use given the app architecture and hosting runtime.
// 5. Prove it works: `npm run build` must pass, then start the app, each wired service must be tested to prove it works end to end.
// 6. Report what changed, the command output that proves step 5, and anything that failed.