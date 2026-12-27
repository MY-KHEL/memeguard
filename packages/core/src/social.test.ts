import { describe, expect, it } from "vitest";
import { socialConfig } from "./social-config";
import {
  evaluateSocialIntelligence,
  scoreConfidence,
  socialCannotUpgradeBlocked,
  socialFreshness,
  type SocialComponentInput,
} from "./social";

const NOW = 1_700_000_000_000;

function opp(partial: Partial<Record<string, number | null>> = {}): SocialComponentInput[] {
  const defaults: Record<string, number> = {
    narrative_momentum: 80,
    independent_attention_growth: 70,
    verified_buyer_participation: 60,
    influencer_credibility: 50,
    attention_sustainability: 40,
  };
  return Object.keys(socialConfig.opportunity.weights).map((key) => {
    const value = key in partial ? partial[key]! : defaults[key]!;
    return value === null
      ? { key, value: null, status: "unavailable" as const }
      : { key, value, status: "ok" as const };
  });
}

function manip(partial: Partial<Record<string, number | null>> = {}): SocialComponentInput[] {
  const defaults: Record<string, number> = {
    coordinated_posting: 20,
    suspicious_promoter_exits: 10,
    influencer_wallet_concentration: 15,
    abnormal_engagement_concentration: 5,
    weak_attribution_in_positive_signal: 0,
  };
  return Object.keys(socialConfig.manipulation.weights).map((key) => {
    const value = key in partial ? partial[key]! : defaults[key]!;
    return value === null
      ? { key, value: null, status: "unavailable" as const }
      : { key, value, status: "ok" as const };
  });
}

describe("evaluateSocialIntelligence", () => {
  it("scores opportunity and manipulation when every component is present", () => {
    const assessment = evaluateSocialIntelligence(
      { opportunity: opp(), manipulation: manip(), asOfMs: NOW, independentManipulationSignals: 2 },
      NOW,
    );
    expect(assessment.opportunity).toBeTypeOf("number");
    expect(assessment.manipulationRisk).toBeTypeOf("number");
    expect(assessment.coverage.availableComponents).toBe(assessment.coverage.totalComponents);
    expect(assessment.decisionContribution.status).toBe("informational");
    expect(assessment.scoreVersion).toBe(socialConfig.config_version);
  });

  it("returns null opportunity when every opportunity component is missing", () => {
    const empty = Object.keys(socialConfig.opportunity.weights).map((key) => ({
      key,
      value: null,
      status: "unavailable" as const,
    }));
    const assessment = evaluateSocialIntelligence(
      { opportunity: empty, manipulation: manip(), asOfMs: NOW, independentManipulationSignals: 2 },
      NOW,
    );
    expect(assessment.opportunity).toBeNull();
    expect(assessment.manipulationRisk).not.toBeNull();
    expect(assessment.coverage.availableComponents).toBeLessThan(assessment.coverage.totalComponents);
  });

  it("does not invent manipulation from missing components", () => {
    const emptyManip = Object.keys(socialConfig.manipulation.weights).map((key) => ({
      key,
      value: null,
      status: "unavailable" as const,
    }));
    const assessment = evaluateSocialIntelligence(
      { opportunity: opp(), manipulation: emptyManip, asOfMs: NOW },
      NOW,
    );
    expect(assessment.manipulationRisk).toBeNull();
    expect(assessment.decisionContribution.reasonCodes).toContain("social_coverage_incomplete");
  });

  it("renormalizes over available opportunity components only", () => {
    const assessment = evaluateSocialIntelligence(
      {
        opportunity: opp({ influencer_credibility: null, attention_sustainability: null }),
        manipulation: manip(),
        asOfMs: NOW,
        independentManipulationSignals: 2,
      },
      NOW,
    );
    expect(assessment.opportunity).not.toBeNull();
    const applied = assessment.opportunityComponents.filter((c) => c.status === "ok");
    expect(applied.every((c) => c.appliedWeight > 0)).toBe(true);
  });

  it("flags high manipulation without enough independent signals", () => {
    const assessment = evaluateSocialIntelligence(
      {
        opportunity: opp(),
        manipulation: manip({
          coordinated_posting: 90,
          suspicious_promoter_exits: 90,
          influencer_wallet_concentration: 90,
          abnormal_engagement_concentration: 90,
          weak_attribution_in_positive_signal: 90,
        }),
        asOfMs: NOW,
        independentManipulationSignals: 1,
      },
      NOW,
    );
    expect(assessment.manipulationRisk).toBeGreaterThanOrEqual(70);
    expect(assessment.decisionContribution.reasonCodes).toContain("manipulation_needs_multiple_independent_signals");
  });
});

describe("socialFreshness and confidence", () => {
  it("treats evidence inside the fresh window as fresh", () => {
    const freshMs = socialConfig.freshness.fresh_within_minutes * 60_000;
    expect(socialFreshness(NOW - freshMs, NOW)).toBe("fresh");
    expect(socialFreshness(NOW - freshMs - 1, NOW)).toBe("stale");
  });

  it("penalizes confidence for missing components and stale evidence", () => {
    const full = scoreConfidence(10, 10, "fresh");
    const missing = scoreConfidence(8, 10, "fresh");
    const stale = scoreConfidence(10, 10, "stale");
    expect(full).toBe(socialConfig.confidence.base_when_full_coverage);
    expect(missing).toBe(full - 2 * socialConfig.confidence.per_missing_component_penalty);
    expect(stale).toBe(full - socialConfig.confidence.stale_penalty);
  });
});

describe("shadow integration invariants", () => {
  it("never lets social upgrade a BLOCKED technical verdict", () => {
    expect(socialCannotUpgradeBlocked("BLOCKED")).toBe(true);
    expect(socialCannotUpgradeBlocked("PASS")).toBe(false);
    expect(socialCannotUpgradeBlocked("UNVERIFIED")).toBe(false);
  });

  it("keeps decisionContribution informational while hooks are off", () => {
    const assessment = evaluateSocialIntelligence(
      { opportunity: opp(), manipulation: manip(), asOfMs: NOW, independentManipulationSignals: 2 },
      NOW,
    );
    expect(assessment.decisionContribution.status).toBe("informational");
  });
});
