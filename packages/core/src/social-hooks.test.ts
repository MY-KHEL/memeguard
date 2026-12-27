import { describe, expect, it } from "vitest";
import { applySocialDecisionHooks } from "./social-hooks";

describe("applySocialDecisionHooks", () => {
  it("does nothing while hooks are disabled", () => {
    const result = applySocialDecisionHooks({
      enabled: false,
      technicalVerdict: "PASS",
      manipulationRisk: 95,
      confidence: 90,
      independentSignals: 3,
      highRiskMinSignals: 2,
      manipulationBlockThreshold: 80,
    });
    expect(result.verdict).toBe("PASS");
    expect(result.applied).toBe(false);
  });

  it("never upgrades a BLOCKED technical verdict", () => {
    const result = applySocialDecisionHooks({
      enabled: true,
      technicalVerdict: "BLOCKED",
      manipulationRisk: 0,
      confidence: 90,
      independentSignals: 0,
      highRiskMinSignals: 2,
      manipulationBlockThreshold: 80,
    });
    expect(result.verdict).toBe("BLOCKED");
  });

  it("does not invent danger when social manipulation is missing", () => {
    const result = applySocialDecisionHooks({
      enabled: true,
      technicalVerdict: "PASS",
      manipulationRisk: null,
      confidence: 90,
      independentSignals: 3,
      highRiskMinSignals: 2,
      manipulationBlockThreshold: 80,
    });
    expect(result.verdict).toBe("PASS");
    expect(result.applied).toBe(false);
  });

  it("downgrades PASS to UNVERIFIED on high-confidence manipulation", () => {
    const result = applySocialDecisionHooks({
      enabled: true,
      technicalVerdict: "PASS",
      manipulationRisk: 90,
      confidence: 80,
      independentSignals: 3,
      highRiskMinSignals: 2,
      manipulationBlockThreshold: 80,
    });
    expect(result.verdict).toBe("UNVERIFIED");
    expect(result.applied).toBe(true);
  });
});
