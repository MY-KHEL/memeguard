import { SOCIAL_CONFIG_VERSION, socialConfig, type SocialConfig } from "./social-config";

/**
 * Phase 7 Social Intelligence scoring. Heuristic indicators only.
 * Does not call evaluateRisk and must not invent PASS. Missing data lowers
 * coverage/confidence; it is not evidence of manipulation.
 */

export type SocialComponentStatus = "ok" | "unavailable";

export interface SocialComponentInput {
  key: string;
  /** Already normalized 0–100 when status is ok. */
  value: number | null;
  status: SocialComponentStatus;
  detail?: string;
}

export type SocialFreshness = "fresh" | "stale" | "missing";

export interface SocialScoreBreakdown {
  key: string;
  raw: number | null;
  weight: number;
  appliedWeight: number;
  contribution: number | null;
  status: SocialComponentStatus;
  detail?: string;
}

export interface SocialAssessment {
  opportunity: number | null;
  manipulationRisk: number | null;
  confidence: number;
  coverage: { availableComponents: number; totalComponents: number };
  freshness: SocialFreshness;
  scoreVersion: string;
  opportunityComponents: SocialScoreBreakdown[];
  manipulationComponents: SocialScoreBreakdown[];
  decisionContribution: { status: "informational"; reasonCodes: string[] };
  asOf: string | null;
  computedAt: string;
}

function clamp01to100(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

function weightedScore(
  inputs: SocialComponentInput[],
  weights: Record<string, number>,
): { score: number | null; components: SocialScoreBreakdown[]; available: number; total: number } {
  const keys = Object.keys(weights);
  const byKey = new Map(inputs.map((input) => [input.key, input]));
  let weightSum = 0;
  let weighted = 0;
  let available = 0;
  const components: SocialScoreBreakdown[] = [];

  for (const key of keys) {
    const weight = weights[key] ?? 0;
    const input = byKey.get(key);
    const status: SocialComponentStatus = input?.status === "ok" && input.value !== null ? "ok" : "unavailable";
    if (status === "ok" && input && input.value !== null) {
      const raw = clamp01to100(input.value);
      weightSum += weight;
      weighted += raw * weight;
      available += 1;
      components.push({
        key,
        raw,
        weight,
        appliedWeight: weight,
        contribution: raw,
        status,
        detail: input.detail,
      });
    } else {
      components.push({
        key,
        raw: null,
        weight,
        appliedWeight: 0,
        contribution: null,
        status: "unavailable",
        detail: input?.detail ?? "component unavailable",
      });
    }
  }

  if (weightSum <= 0 || available === 0) {
    return { score: null, components, available, total: keys.length };
  }
  return {
    score: Math.round(weighted / weightSum),
    components,
    available,
    total: keys.length,
  };
}

export function socialFreshness(
  asOfMs: number | null,
  nowMs: number,
  config: SocialConfig = socialConfig,
): SocialFreshness {
  if (asOfMs === null || !Number.isFinite(asOfMs)) return "missing";
  const ageMinutes = (nowMs - asOfMs) / 60_000;
  if (ageMinutes <= config.freshness.fresh_within_minutes) return "fresh";
  if (ageMinutes <= config.freshness.stale_after_minutes) return "stale";
  return "stale";
}

export function scoreConfidence(
  available: number,
  total: number,
  freshness: SocialFreshness,
  config: SocialConfig = socialConfig,
): number {
  if (total <= 0) return 0;
  const missing = Math.max(0, total - available);
  let confidence = config.confidence.base_when_full_coverage - missing * config.confidence.per_missing_component_penalty;
  if (freshness === "stale") confidence -= config.confidence.stale_penalty;
  if (freshness === "missing") confidence = Math.min(confidence, config.confidence.per_missing_component_penalty);
  return Math.max(0, Math.min(100, Math.round(confidence)));
}

/**
 * Build opportunity + manipulation assessments from normalized components.
 * High opportunity never cancels high manipulation. Missing inputs do not raise manipulation.
 */
export function evaluateSocialIntelligence(
  input: {
    opportunity: SocialComponentInput[];
    manipulation: SocialComponentInput[];
    asOfMs: number | null;
    independentManipulationSignals?: number;
  },
  nowMs = Date.now(),
  config: SocialConfig = socialConfig,
): SocialAssessment {
  const opportunity = weightedScore(input.opportunity, config.opportunity.weights);
  const manipulation = weightedScore(input.manipulation, config.manipulation.weights);
  const available = opportunity.available + manipulation.available;
  const total = opportunity.total + manipulation.total;
  const freshness = socialFreshness(input.asOfMs, nowMs, config);
  const confidence = scoreConfidence(available, total, freshness, config);
  const reasonCodes: string[] = [];
  if (freshness === "stale" || freshness === "missing") reasonCodes.push("social_evidence_stale_or_missing");
  if (available < total) reasonCodes.push("social_coverage_incomplete");
  const independent = input.independentManipulationSignals ?? 0;
  if (
    manipulation.score !== null &&
    manipulation.score >= 70 &&
    independent < config.manipulation.high_risk_min_independent_signals
  ) {
    reasonCodes.push("manipulation_needs_multiple_independent_signals");
  }

  return {
    opportunity: opportunity.score,
    manipulationRisk: manipulation.score,
    confidence,
    coverage: { availableComponents: available, totalComponents: total },
    freshness,
    scoreVersion: config.config_version || SOCIAL_CONFIG_VERSION,
    opportunityComponents: opportunity.components,
    manipulationComponents: manipulation.components,
    decisionContribution: { status: "informational", reasonCodes },
    asOf: input.asOfMs === null ? null : new Date(input.asOfMs).toISOString(),
    computedAt: new Date(nowMs).toISOString(),
  };
}

/** Shadow invariant: social never upgrades a BLOCKED technical verdict. */
export function socialCannotUpgradeBlocked(technicalVerdict: "PASS" | "BLOCKED" | "UNVERIFIED"): boolean {
  return technicalVerdict === "BLOCKED";
}
