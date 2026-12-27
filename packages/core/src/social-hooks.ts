/**
 * Phase 7 decision hooks. Off by default (`SOCIAL_DECISION_HOOKS`).
 * Safe merge only: social never upgrades BLOCKED; missing social never invents danger;
 * high-confidence manipulation may downgrade PASS → UNVERIFIED (never invents PASS).
 */
import { socialCannotUpgradeBlocked } from "./social";

export type TechnicalVerdict = "PASS" | "BLOCKED" | "UNVERIFIED";

export function applySocialDecisionHooks(input: {
  enabled: boolean;
  technicalVerdict: TechnicalVerdict;
  manipulationRisk: number | null;
  confidence: number;
  independentSignals: number;
  highRiskMinSignals: number;
  manipulationBlockThreshold: number;
}): { verdict: TechnicalVerdict; applied: boolean; reason?: string } {
  if (!input.enabled) {
    return { verdict: input.technicalVerdict, applied: false, reason: "social decision hooks disabled" };
  }
  if (socialCannotUpgradeBlocked(input.technicalVerdict) || input.technicalVerdict === "BLOCKED") {
    return { verdict: "BLOCKED", applied: false, reason: "technical BLOCKED remains authoritative" };
  }
  if (input.manipulationRisk === null) {
    return {
      verdict: input.technicalVerdict,
      applied: false,
      reason: "missing social does not invent danger",
    };
  }
  if (
    input.technicalVerdict === "PASS" &&
    input.manipulationRisk >= input.manipulationBlockThreshold &&
    input.independentSignals >= input.highRiskMinSignals &&
    input.confidence >= 50
  ) {
    return {
      verdict: "UNVERIFIED",
      applied: true,
      reason: "high-confidence manipulation downgraded PASS to UNVERIFIED",
    };
  }
  return { verdict: input.technicalVerdict, applied: false, reason: "social within informational band" };
}
