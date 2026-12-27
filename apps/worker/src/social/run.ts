import { and, desc, eq, sql } from "drizzle-orm";
import {
  applySocialDecisionHooks,
  coordinationComponents,
  evaluateSocialIntelligence,
  socialConfig,
  SOCIAL_CONFIG_VERSION,
  type SocialComponentInput,
} from "@meme-guard/core";
import { schema, type Database } from "@meme-guard/db";
import type { Providers } from "@meme-guard/providers";
import type { JobStats } from "@meme-guard/shared-types";
import type Redis from "ioredis";
import type { Logger } from "../logger";

export const SOCIAL_WANTED_KEY = "social:wanted";
const DEDUPE_PREFIX = "social:dedupe:";

export function createSocialWorker(deps: {
  db: Database;
  redis: Redis;
  providers: Providers;
  log: Logger;
  enabled: boolean;
  decisionHooks: boolean;
  intervalMs: number;
  perCycle: number;
  now?: () => Date;
}) {
  let timer: NodeJS.Timeout | null = null;
  let stopped = false;
  const stats: JobStats = { lastRunAt: null, lastCycleMs: null, lastError: null };
  const now = deps.now ?? (() => new Date());

  if (deps.decisionHooks) {
    deps.log.warn("SOCIAL_DECISION_HOOKS is on: may downgrade PASS→UNVERIFIED only; never upgrades BLOCKED");
  }

  async function pickMints(): Promise<string[]> {
    const wanted = await deps.redis.smembers(SOCIAL_WANTED_KEY).catch(() => [] as string[]);
    const rows = await deps.db
      .select({ mint: schema.tokens.mint })
      .from(schema.tokens)
      .where(sql`${schema.tokens.lastSnapshotAt} is not null`)
      .orderBy(desc(schema.tokens.lastSnapshotAt))
      .limit(deps.perCycle * 3);
    const ordered = [...wanted, ...rows.map((r) => r.mint)];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const mint of ordered) {
      if (seen.has(mint)) continue;
      seen.add(mint);
      out.push(mint);
      if (out.length >= deps.perCycle) break;
    }
    return out;
  }

  async function assessMint(mint: string) {
    const dedupeKey = `${DEDUPE_PREFIX}${mint}`;
    const locked = await deps.redis.set(dedupeKey, "1", "EX", Math.max(60, Math.floor(deps.intervalMs / 2000)), "NX");
    if (locked !== "OK") return;

    const token = await deps.db.select().from(schema.tokens).where(eq(schema.tokens.mint, mint)).limit(1);
    const symbol = token[0]?.symbol ?? null;
    const asOf = now();
    const sinceIso = new Date(asOf.getTime() - 7 * 86_400_000).toISOString();

    const [mindshare, mentions] = await Promise.all([
      deps.providers.mindshare.forMint(mint),
      deps.providers.xMentions.searchTokenMentions({ mint, symbol, sinceIso }),
    ]);

    if (mindshare.ok) {
      for (const obs of mindshare.data) {
        let [narrative] = await deps.db
          .select()
          .from(schema.mindshareNarratives)
          .where(eq(schema.mindshareNarratives.key, obs.narrativeKey))
          .limit(1);
        if (!narrative) {
          [narrative] = await deps.db
            .insert(schema.mindshareNarratives)
            .values({
              key: obs.narrativeKey,
              displayName: obs.displayName,
              metadata: { fixture: obs.matchMethod === "fixture" },
            })
            .returning();
        }
        if (!narrative) continue;
        await deps.db.insert(schema.mindshareSnapshots).values({
          narrativeId: narrative.id,
          provider: deps.providers.mindshare.mode() === "fixture" ? "fixture" : "mindshare",
          observedAt: asOf,
          mindshareShare: String(obs.mindshareShare),
          reportedDelta7d: String(obs.reportedDelta7d),
          sourceRef: obs.matchMethod,
        });
        const [existingLink] = await deps.db
          .select()
          .from(schema.tokenMindshare)
          .where(and(eq(schema.tokenMindshare.mint, mint), eq(schema.tokenMindshare.narrativeId, narrative.id)))
          .limit(1);
        if (existingLink) {
          await deps.db
            .update(schema.tokenMindshare)
            .set({
              matchMethod: obs.matchMethod,
              confidence: obs.confidence,
              evidence: { share: obs.mindshareShare, delta7d: obs.reportedDelta7d },
              observedAt: asOf,
            })
            .where(eq(schema.tokenMindshare.id, existingLink.id));
        } else {
          await deps.db.insert(schema.tokenMindshare).values({
            mint,
            narrativeId: narrative.id,
            matchMethod: obs.matchMethod,
            confidence: obs.confidence,
            evidence: { share: obs.mindshareShare, delta7d: obs.reportedDelta7d },
            observedAt: asOf,
          });
        }
      }
    }

    let uniqueAuthors = 0;
    let nearSync = 0;
    let engagementTopShare = 0;
    if (mentions.ok) {
      const authors = new Set(mentions.data.map((m) => m.authorId));
      uniqueAuthors = authors.size;
      nearSync = mentions.data.length;
      const likes = mentions.data.map((m) => m.likes).sort((a, b) => b - a);
      const total = likes.reduce((a, b) => a + b, 0) || 1;
      engagementTopShare = likes.slice(0, Math.max(1, Math.ceil(likes.length * 0.2))).reduce((a, b) => a + b, 0) / total;
      for (const mention of mentions.data) {
        let [account] = await deps.db
          .select()
          .from(schema.socialAccounts)
          .where(
            and(eq(schema.socialAccounts.provider, "x"), eq(schema.socialAccounts.providerAccountId, mention.authorId)),
          )
          .limit(1);
        if (account) {
          await deps.db
            .update(schema.socialAccounts)
            .set({ handle: mention.handle, observedAt: asOf })
            .where(eq(schema.socialAccounts.id, account.id));
        } else {
          [account] = await deps.db
            .insert(schema.socialAccounts)
            .values({
              provider: "x",
              providerAccountId: mention.authorId,
              handle: mention.handle,
              metrics: {},
              observedAt: asOf,
            })
            .returning();
        }
        const [existingMention] = await deps.db
          .select()
          .from(schema.socialMentions)
          .where(
            and(eq(schema.socialMentions.provider, "x"), eq(schema.socialMentions.providerPostId, mention.providerPostId)),
          )
          .limit(1);
        if (!existingMention) {
          await deps.db.insert(schema.socialMentions).values({
            provider: "x",
            providerPostId: mention.providerPostId,
            accountId: account?.id ?? null,
            mint,
            matchMethod: mention.matchMethod,
            postedAt: new Date(mention.postedAt),
            engagement: { likes: mention.likes, replies: mention.replies, reposts: mention.reposts },
            excerptRef: null,
            observedAt: asOf,
          });
        }
      }
    }

    const opportunity: SocialComponentInput[] = [];
    if (mindshare.ok && mindshare.data[0]) {
      const obs = mindshare.data[0];
      const momentum = Math.max(0, Math.min(100, Math.round(50 + obs.reportedDelta7d * 100)));
      opportunity.push(
        { key: "narrative_momentum", value: momentum, status: "ok", detail: `delta7d ${obs.reportedDelta7d}` },
        { key: "independent_attention_growth", value: Math.min(100, uniqueAuthors * 20), status: "ok", detail: `${uniqueAuthors} authors` },
        { key: "verified_buyer_participation", value: null, status: "unavailable", detail: "attribution not enabled in shadow" },
        { key: "influencer_credibility", value: 35, status: "ok", detail: "fixture quality floor" },
        {
          key: "attention_sustainability",
          value: Math.min(100, Math.round(obs.mindshareShare * 800)),
          status: "ok",
          detail: `mindshare share ${obs.mindshareShare}`,
        },
      );
    } else {
      for (const key of [
        "narrative_momentum",
        "independent_attention_growth",
        "verified_buyer_participation",
        "influencer_credibility",
        "attention_sustainability",
      ]) {
        opportunity.push({
          key,
          value: null,
          status: "unavailable",
          detail: mindshare.ok ? "empty mindshare" : (mindshare.error ?? mindshare.reason),
        });
      }
    }

    const coord = coordinationComponents({
      nearSyncPostCount: nearSync,
      uniqueAuthors,
      engagementTopShare,
      linkedWalletExitCount: 0,
    });

    if (coord.independentSignals >= 2) {
      await deps.db.insert(schema.coordinationSignals).values({
        mint,
        windowStart: new Date(asOf.getTime() - 86_400_000),
        windowEnd: asOf,
        signalType: "fixture_multi_signal",
        severity: Math.min(100, coord.independentSignals * 30),
        features: { nearSync, uniqueAuthors, engagementTopShare },
        evidenceIds: [],
        detectorVersion: "social-coord-v1",
      });
    }

    const assessment = evaluateSocialIntelligence(
      {
        opportunity,
        manipulation: coord.components,
        asOfMs: asOf.getTime(),
        independentManipulationSignals: coord.independentSignals,
      },
      asOf.getTime(),
    );

    await deps.db.insert(schema.socialRiskSnapshots).values({
      mint,
      opportunity: assessment.opportunity,
      manipulationRisk: assessment.manipulationRisk,
      confidence: assessment.confidence,
      coverage: assessment.coverage,
      components: {
        opportunity: assessment.opportunityComponents,
        manipulation: assessment.manipulationComponents,
        providerModes: {
          mindshare: deps.providers.mindshare.mode(),
          x: deps.providers.xMentions.mode(),
        },
      },
      freshness: assessment.freshness,
      scoreVersion: assessment.scoreVersion || SOCIAL_CONFIG_VERSION,
      asOf,
      computedAt: asOf,
      decisionContribution: assessment.decisionContribution,
    });

    if (deps.decisionHooks) {
      const [latestRisk] = await deps.db
        .select()
        .from(schema.riskReports)
        .where(eq(schema.riskReports.mint, mint))
        .orderBy(desc(schema.riskReports.ts))
        .limit(1);
      if (latestRisk) {
        const hooked = applySocialDecisionHooks({
          enabled: true,
          technicalVerdict: latestRisk.verdict as "PASS" | "BLOCKED" | "UNVERIFIED",
          manipulationRisk: assessment.manipulationRisk,
          confidence: assessment.confidence,
          independentSignals: coord.independentSignals,
          highRiskMinSignals: socialConfig.manipulation.high_risk_min_independent_signals,
          manipulationBlockThreshold: 80,
        });
        if (hooked.applied && hooked.verdict === "UNVERIFIED" && latestRisk.verdict === "PASS") {
          const hardFails = Array.isArray(latestRisk.hardFailReasons)
            ? [...(latestRisk.hardFailReasons as unknown[])]
            : [];
          hardFails.push({
            rule: "social_decision_hooks",
            value: assessment.manipulationRisk,
            threshold: 80,
            result: "fail",
            detail: hooked.reason,
          });
          await deps.db.insert(schema.riskReports).values({
            mint,
            ts: asOf,
            verdict: "UNVERIFIED",
            score: latestRisk.score,
            hardFailReasons: hardFails,
            scoreBreakdown: latestRisk.scoreBreakdown,
            rawSources: latestRisk.rawSources,
            configVersion: latestRisk.configVersion,
          });
          deps.log.info({ mint, reason: hooked.reason }, "social hooks downgraded PASS to UNVERIFIED");
        }
      }
    }

    await deps.redis.srem(SOCIAL_WANTED_KEY, mint).catch(() => undefined);
  }

  async function tick() {
    if (!deps.enabled) {
      stats.lastRunAt = new Date().toISOString();
      stats.lastCycleMs = 0;
      stats.lastError = null;
      return;
    }
    const started = performance.now();
    try {
      const mints = await pickMints();
      for (const mint of mints) {
        await assessMint(mint);
      }
      stats.lastError = null;
      deps.log.info({ count: mints.length }, "social cycle complete");
    } catch (error) {
      stats.lastError = error instanceof Error ? error.message : String(error);
      deps.log.warn({ err: stats.lastError }, "social tick failed");
    } finally {
      stats.lastRunAt = new Date().toISOString();
      stats.lastCycleMs = Math.round(performance.now() - started);
    }
  }

  return {
    stats: () => stats,
    start() {
      stopped = false;
      if (!deps.enabled) {
        deps.log.info("social intelligence worker idle (SOCIAL_INTELLIGENCE off)");
        void tick();
        return;
      }
      void tick();
      timer = setInterval(() => {
        if (!stopped) void tick();
      }, deps.intervalMs);
    },
    stop() {
      stopped = true;
      if (timer) clearInterval(timer);
      timer = null;
    },
    runOnce: tick,
  };
}
