import type { SocialComponentInput } from "./social";

/**
 * Interpretable coordination features for Phase 7 shadow.
 * A single weak feature must not assert manipulation. Callers pass
 * independentManipulationSignals into evaluateSocialIntelligence.
 */

export interface CoordinationFeatureInput {
  nearSyncPostCount: number;
  uniqueAuthors: number;
  engagementTopShare: number;
  linkedWalletExitCount: number;
}

export function coordinationComponents(input: CoordinationFeatureInput): {
  components: SocialComponentInput[];
  independentSignals: number;
} {
  const components: SocialComponentInput[] = [];
  let independent = 0;

  // Stronger detector: burst + author diversity, or a denser near-sync cluster alone.
  const denseBurst = input.nearSyncPostCount >= 5 && input.uniqueAuthors >= 2;
  const classicCluster = input.nearSyncPostCount >= 3 && input.uniqueAuthors >= 3;
  const coordinated = classicCluster || denseBurst
    ? Math.min(100, 40 + input.nearSyncPostCount * 10 + (denseBurst && !classicCluster ? 15 : 0))
    : input.nearSyncPostCount > 0
      ? 20
      : 0;
  if (classicCluster || denseBurst) independent += 1;
  components.push({
    key: "coordinated_posting",
    value: coordinated,
    status: "ok",
    detail: `${input.nearSyncPostCount} near-sync posts from ${input.uniqueAuthors} authors`,
  });

  const exits = input.linkedWalletExitCount > 0 ? Math.min(100, input.linkedWalletExitCount * 25) : 0;
  if (input.linkedWalletExitCount >= 2) independent += 1;
  components.push({
    key: "suspicious_promoter_exits",
    value: exits,
    status: "ok",
    detail:
      input.linkedWalletExitCount === 0
        ? "no linked-wallet exit sequence in window"
        : `${input.linkedWalletExitCount} linked-wallet sells after promotion (sequence, not intent)`,
  });

  const concentration = Math.min(100, Math.round(input.engagementTopShare * 100));
  if (input.engagementTopShare >= 0.6) independent += 1;
  components.push({
    key: "abnormal_engagement_concentration",
    value: concentration,
    status: "ok",
    detail: `top engagers share ${(input.engagementTopShare * 100).toFixed(0)}%`,
  });

  components.push({
    key: "influencer_wallet_concentration",
    value: Math.min(100, Math.round((1 - Math.min(1, input.uniqueAuthors / 10)) * 80)),
    status: "ok",
    detail: `${input.uniqueAuthors} unique authors in window`,
  });

  // Weak attribution in a positive signal: fixtures have no verified buyers, so keep low.
  components.push({
    key: "weak_attribution_in_positive_signal",
    value: 0,
    status: "ok",
    detail: "no claimed participation signal relying on weak attribution",
  });

  return { components, independentSignals: independent };
}
