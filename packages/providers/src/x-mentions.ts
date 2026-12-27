import { z } from "zod";
import { createProviderClient } from "./client";
import { fail, succeed, type ProviderDeps, type ProviderResult } from "./types";

/**
 * X mention adapter (Phase 7).
 * Live path: GET https://api.x.com/2/tweets/search/recent (Bearer token).
 * Docs: X API v2 Recent Search — CA-first query, public_metrics + author expansion.
 * Without X_BEARER_TOKEN, returns deterministic fixtures.
 */

export interface SocialMentionCandidate {
  providerPostId: string;
  authorId: string;
  handle: string;
  postedAt: string;
  matchMethod: "contract" | "ticker_corroborated" | "fixture";
  likes: number;
  replies: number;
  reposts: number;
}

export interface XMentionsProvider {
  searchTokenMentions(input: {
    mint: string;
    symbol?: string | null;
    sinceIso: string;
  }): Promise<ProviderResult<SocialMentionCandidate[]>>;
  mode(): "fixture" | "live" | "live_pending" | "not_configured";
}

const X_BASE = "https://api.x.com";

const recentSchema = z
  .object({
    data: z
      .array(
        z
          .object({
            id: z.string(),
            text: z.string().optional(),
            author_id: z.string().optional(),
            created_at: z.string().optional(),
            public_metrics: z
              .object({
                like_count: z.number().optional(),
                reply_count: z.number().optional(),
                retweet_count: z.number().optional(),
              })
              .passthrough()
              .optional(),
          })
          .passthrough(),
      )
      .optional(),
    includes: z
      .object({
        users: z
          .array(
            z
              .object({
                id: z.string(),
                username: z.string().optional(),
              })
              .passthrough(),
          )
          .optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

function hashUnit(mint: string): number {
  let h = 0;
  for (let i = 0; i < mint.length; i++) h = (h * 33 + mint.charCodeAt(i)) >>> 0;
  return (h % 1000) / 1000;
}

function fixtureMentions(mint: string, nowMs: number): SocialMentionCandidate[] {
  const u = hashUnit(mint);
  const count = 1 + Math.floor(u * 4);
  const out: SocialMentionCandidate[] = [];
  for (let i = 0; i < count; i++) {
    out.push({
      providerPostId: `fixture-${mint.slice(0, 8)}-${i}`,
      authorId: `fixture-author-${i}`,
      handle: `fixture_user_${i}`,
      postedAt: new Date(nowMs - i * 3_600_000).toISOString(),
      matchMethod: "fixture",
      likes: Math.floor(u * 40) + i,
      replies: Math.floor(u * 8),
      reposts: Math.floor(u * 5),
    });
  }
  return out;
}

/** Prefer exact CA match; optional ticker is corroboration only. */
function buildQuery(mint: string, symbol?: string | null): string {
  const ca = `"${mint}"`;
  const ticker = symbol && /^[A-Za-z0-9]{2,12}$/.test(symbol) ? ` OR ("$${symbol}" ${mint.slice(0, 8)})` : "";
  return `(${ca}${ticker}) -is:retweet lang:en`;
}

export function createXMentions(deps: ProviderDeps): XMentionsProvider {
  const token = deps.env.X_BEARER_TOKEN?.trim();
  const hasKey = Boolean(token);
  const now = deps.now ?? (() => Date.now());
  const http = hasKey
    ? createProviderClient(
        {
          name: "x",
          baseUrl: X_BASE,
          rateLimitPerMinute: 40,
          timeoutMs: 15_000,
          defaultHeaders: { authorization: `Bearer ${token}` },
        },
        deps,
      )
    : null;

  return {
    mode() {
      if (hasKey) return "live";
      return "fixture";
    },
    async searchTokenMentions(input) {
      if (!http || !hasKey) {
        try {
          return succeed("x", fixtureMentions(input.mint, now()), false);
        } catch (error) {
          return fail("x", "unavailable", error instanceof Error ? error.message : String(error));
        }
      }

      const startTime = input.sinceIso;
      const res = await http.request({
        path: "/2/tweets/search/recent",
        query: {
          query: buildQuery(input.mint, input.symbol),
          max_results: 50,
          start_time: startTime,
          "tweet.fields": "created_at,public_metrics,author_id",
          expansions: "author_id",
          "user.fields": "username",
        },
        schema: recentSchema,
        cache: { parts: ["x-recent", input.mint, startTime.slice(0, 13)], ttlSeconds: 120 },
        bucket: "x-search",
        bucketLimitPerMinute: 40,
        notFoundStatuses: [404],
      });
      if (!res.ok) return res;

      const users = new Map<string, string>();
      for (const u of res.data.includes?.users ?? []) {
        if (u.username) users.set(u.id, u.username);
      }

      const mintLower = input.mint.toLowerCase();
      const symbolLower = input.symbol?.toLowerCase() ?? null;
      const out: SocialMentionCandidate[] = [];
      for (const tw of res.data.data ?? []) {
        const text = (tw.text ?? "").toLowerCase();
        const hasCa = text.includes(mintLower);
        const hasTicker = symbolLower ? text.includes(`$${symbolLower}`) || text.includes(symbolLower) : false;
        if (!hasCa && !hasTicker) continue;
        out.push({
          providerPostId: tw.id,
          authorId: tw.author_id ?? "unknown",
          handle: users.get(tw.author_id ?? "") ?? tw.author_id ?? "unknown",
          postedAt: tw.created_at ?? new Date(now()).toISOString(),
          matchMethod: hasCa ? "contract" : "ticker_corroborated",
          likes: tw.public_metrics?.like_count ?? 0,
          replies: tw.public_metrics?.reply_count ?? 0,
          reposts: tw.public_metrics?.retweet_count ?? 0,
        });
      }
      return succeed("x", out, res.fromCache);
    },
  };
}
