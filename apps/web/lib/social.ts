import { desc, eq } from "drizzle-orm";
import { schema } from "@meme-guard/db";
import type { SocialIntelligenceDto } from "@meme-guard/shared-types";
import { getDb } from "@/lib/db";
import { getRedis, getProviders } from "@/lib/providers";
import { getWebEnv } from "@/lib/env";

export const SOCIAL_WANTED_KEY = "social:wanted";

export async function loadSocialIntelligence(mint: string): Promise<SocialIntelligenceDto> {
  const enabled = Boolean(getWebEnv().SOCIAL_INTELLIGENCE);
  const [row] = await getDb()
    .db.select()
    .from(schema.socialRiskSnapshots)
    .where(eq(schema.socialRiskSnapshots.mint, mint))
    .orderBy(desc(schema.socialRiskSnapshots.computedAt))
    .limit(1);

  let refreshStatus: "idle" | "queued" | "unavailable" = "idle";
  let requestedAt: string | null = null;
  try {
    const queued = await getRedis().sismember(SOCIAL_WANTED_KEY, mint);
    if (queued) {
      refreshStatus = "queued";
      requestedAt = new Date().toISOString();
    }
  } catch {
    refreshStatus = "unavailable";
  }

  const modes = {
    mindshare: getProviders().mindshare.mode(),
    x: getProviders().xMentions.mode(),
  };

  if (!row) {
    if (enabled) {
      try {
        await getRedis().sadd(SOCIAL_WANTED_KEY, mint);
        refreshStatus = "queued";
        requestedAt = new Date().toISOString();
      } catch {
        refreshStatus = "unavailable";
      }
    }
    return {
      mint,
      opportunity: null,
      manipulationRisk: null,
      confidence: 0,
      coverage: { availableComponents: 0, totalComponents: 10 },
      freshness: "missing",
      scoreVersion: "pending",
      opportunityComponents: [],
      manipulationComponents: [],
      decisionContribution: { status: "informational", reasonCodes: ["social_snapshot_pending"] },
      asOf: null,
      computedAt: new Date(0).toISOString(),
      refresh: { status: refreshStatus, requestedAt },
      pending: true,
      providerModes: modes,
    };
  }

  const components = (row.components ?? {}) as {
    opportunity?: SocialIntelligenceDto["opportunityComponents"];
    manipulation?: SocialIntelligenceDto["manipulationComponents"];
    providerModes?: SocialIntelligenceDto["providerModes"];
  };
  const contribution = (row.decisionContribution ?? { status: "informational", reasonCodes: [] }) as SocialIntelligenceDto["decisionContribution"];

  return {
    mint,
    opportunity: row.opportunity,
    manipulationRisk: row.manipulationRisk,
    confidence: row.confidence,
    coverage: (row.coverage ?? { availableComponents: 0, totalComponents: 10 }) as SocialIntelligenceDto["coverage"],
    freshness: row.freshness,
    scoreVersion: row.scoreVersion,
    opportunityComponents: Array.isArray(components.opportunity) ? components.opportunity : [],
    manipulationComponents: Array.isArray(components.manipulation) ? components.manipulation : [],
    decisionContribution: {
      status: "informational",
      reasonCodes: Array.isArray(contribution.reasonCodes) ? contribution.reasonCodes : [],
    },
    asOf: row.asOf ? row.asOf.toISOString() : null,
    computedAt: row.computedAt.toISOString(),
    refresh: { status: refreshStatus, requestedAt },
    providerModes: components.providerModes ?? modes,
  };
}

export async function enqueueSocialRefresh(mint: string): Promise<{ status: "queued" | "disabled"; requestedAt: string | null }> {
  if (!getWebEnv().SOCIAL_INTELLIGENCE) {
    return { status: "disabled", requestedAt: null };
  }
  const requestedAt = new Date().toISOString();
  await getRedis().sadd(SOCIAL_WANTED_KEY, mint);
  await getRedis().del(`social:dedupe:${mint}`).catch(() => undefined);
  return { status: "queued", requestedAt };
}
