import { z } from "zod";
import { createProviderClient } from "./client";
import { fail, succeed, type ProviderDeps, type ProviderResult } from "./types";

/**
 * Mindshare / narrative adapter (Phase 7).
 * Live path prefers Cookie.fun contract lookup when COOKIE_API_KEY is set:
 *   GET https://api.cookie.fun/v2/agents/contractAddress/{ca}?interval=_7Days
 *   Auth: x-api-key (solagent / Cookie Data Swarm docs).
 * KAITO_API_KEY alone stays live_pending until Kaito public docs are wired.
 * Without keys, returns deterministic fixtures.
 */

export interface MindshareObservation {
  narrativeKey: string;
  displayName: string;
  mindshareShare: number;
  reportedDelta7d: number;
  matchMethod: "contract" | "metadata" | "fixture";
  confidence: number;
}

export interface MindshareProvider {
  forMint(mint: string): Promise<ProviderResult<MindshareObservation[]>>;
  mode(): "fixture" | "live" | "live_pending" | "not_configured";
}

const COOKIE_BASE = "https://api.cookie.fun";

const cookieAgentSchema = z
  .object({
    ok: z.boolean().optional(),
    success: z.boolean().optional(),
    agentName: z.string().optional(),
    name: z.string().optional(),
    twitterUsernames: z.array(z.string()).optional(),
    contracts: z
      .array(z.object({ chain: z.string().optional(), contractAddress: z.string().optional() }).passthrough())
      .optional(),
    mindshare: z.number().optional(),
    mindShare: z.number().optional(),
    percentage: z.number().optional(),
    delta7d: z.number().optional(),
    mindshareDeltaPercent7d: z.number().optional(),
    data: z
      .object({
        agentName: z.string().optional(),
        name: z.string().optional(),
        mindshare: z.number().optional(),
        mindShare: z.number().optional(),
        mindshareDeltaPercent7d: z.number().optional(),
        contracts: z
          .array(z.object({ chain: z.string().optional(), contractAddress: z.string().optional() }).passthrough())
          .optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

function hashUnit(mint: string): number {
  let h = 0;
  for (let i = 0; i < mint.length; i++) h = (h * 31 + mint.charCodeAt(i)) >>> 0;
  return (h % 1000) / 1000;
}

function fixtureObservations(mint: string): MindshareObservation[] {
  const u = hashUnit(mint);
  return [
    {
      narrativeKey: "fixture-solana-memes",
      displayName: "Solana memes (fixture)",
      mindshareShare: Number((0.02 + u * 0.08).toFixed(4)),
      reportedDelta7d: Number((u * 0.4 - 0.1).toFixed(4)),
      matchMethod: "fixture",
      confidence: 40,
    },
  ];
}

function mapCookie(raw: z.infer<typeof cookieAgentSchema>, mint: string): MindshareObservation[] {
  const d = raw.data ?? raw;
  const name = d.agentName ?? d.name ?? "cookie-agent";
  const shareRaw = d.mindshare ?? d.mindShare ?? raw.mindshare ?? raw.mindShare ?? raw.percentage;
  if (typeof shareRaw !== "number" || !Number.isFinite(shareRaw)) return [];
  // Cookie often reports percent 0–100; normalize to 0–1 share.
  const mindshareShare = shareRaw > 1 ? shareRaw / 100 : shareRaw;
  const delta =
    d.mindshareDeltaPercent7d ?? raw.mindshareDeltaPercent7d ?? raw.delta7d ?? 0;
  const deltaShare = typeof delta === "number" ? (Math.abs(delta) > 1 ? delta / 100 : delta) : 0;
  const contracts = d.contracts ?? raw.contracts ?? [];
  const matched = contracts.some(
    (c) => c.contractAddress && c.contractAddress.toLowerCase() === mint.toLowerCase(),
  );
  return [
    {
      narrativeKey: `cookie:${name.toLowerCase().replace(/\s+/g, "-")}`,
      displayName: name,
      mindshareShare,
      reportedDelta7d: deltaShare,
      matchMethod: matched || contracts.length === 0 ? "contract" : "metadata",
      confidence: matched ? 70 : 55,
    },
  ];
}

export function createMindshare(deps: ProviderDeps): MindshareProvider {
  const cookieKey = deps.env.COOKIE_API_KEY?.trim();
  const kaitoKey = deps.env.KAITO_API_KEY?.trim();
  const hasCookie = Boolean(cookieKey);
  const hasKaitoOnly = Boolean(kaitoKey) && !hasCookie;

  const http = hasCookie
    ? createProviderClient(
        {
          name: "mindshare",
          baseUrl: COOKIE_BASE,
          rateLimitPerMinute: 30,
          timeoutMs: 15_000,
          defaultHeaders: { "x-api-key": cookieKey! },
        },
        deps,
      )
    : null;

  return {
    mode() {
      if (hasCookie) return "live";
      if (hasKaitoOnly) return "live_pending";
      return "fixture";
    },
    async forMint(mint) {
      if (hasKaitoOnly && !hasCookie) {
        return fail("mindshare", "not_configured", "Kaito live adapter pending public docs; set COOKIE_API_KEY for Cookie.fun");
      }
      if (!http || !hasCookie) {
        try {
          return succeed("mindshare", fixtureObservations(mint), false);
        } catch (error) {
          return fail("mindshare", "unavailable", error instanceof Error ? error.message : String(error));
        }
      }

      const res = await http.request({
        path: `/v2/agents/contractAddress/${encodeURIComponent(mint)}`,
        query: { interval: "_7Days" },
        schema: cookieAgentSchema,
        cache: { parts: ["cookie-ca", mint], ttlSeconds: 300 },
        bucket: "cookie-mindshare",
        bucketLimitPerMinute: 30,
        notFoundStatuses: [404],
      });
      if (!res.ok) {
        if (res.reason === "not_found") return succeed("mindshare", [], false);
        return res;
      }
      try {
        return succeed("mindshare", mapCookie(res.data, mint), res.fromCache);
      } catch (error) {
        return fail("mindshare", "invalid_response", error instanceof Error ? error.message : String(error));
      }
    },
  };
}
