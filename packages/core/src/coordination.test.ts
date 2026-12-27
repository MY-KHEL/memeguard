import { describe, expect, it } from "vitest";
import { coordinationComponents } from "./coordination";
import { socialConfig } from "./social-config";

describe("coordinationComponents", () => {
  it("needs multiple independent signals before counting high coordination", () => {
    const weak = coordinationComponents({
      nearSyncPostCount: 1,
      uniqueAuthors: 1,
      engagementTopShare: 0.2,
      linkedWalletExitCount: 0,
    });
    expect(weak.independentSignals).toBe(0);

    const strong = coordinationComponents({
      nearSyncPostCount: 5,
      uniqueAuthors: 5,
      engagementTopShare: 0.7,
      linkedWalletExitCount: 2,
    });
    expect(strong.independentSignals).toBeGreaterThanOrEqual(socialConfig.manipulation.high_risk_min_independent_signals);
  });
});
