import { describe, expect, it } from "vitest";
import { factorLabel, formatRiskCell, resultLabel, ruleLabel, sourceLabel } from "./risk-labels";

describe("risk labels", () => {
  it("maps known rules and factors to plain language", () => {
    expect(ruleLabel("mint_authority_revoked")).toBe("Mint authority revoked");
    expect(ruleLabel("fresh_wallets")).toBe("Fresh wallets in top holders");
    expect(factorLabel("holder_distribution")).toBe("Holder distribution");
    expect(resultLabel("unverified")).toBe("Unverified");
    expect(sourceLabel("rugcheck")).toBe("RugCheck");
  });

  it("falls back to a readable title for unknown ids", () => {
    expect(ruleLabel("custom_new_rule")).toBe("Custom New Rule");
  });

  it("formats percent and SOL cells for the matching rules", () => {
    expect(formatRiskCell("sell_simulation", 12.5)).toBe("12.5%");
    expect(formatRiskCell("min_liquidity", 4.2)).toBe("4.2 SOL");
    expect(formatRiskCell("volume_vs_mcap", 0.85)).toBe("0.85×");
    expect(formatRiskCell("liquidity_locked_or_burned", "bonding_curve")).toBe("on bonding curve");
    expect(formatRiskCell("mint_authority_revoked", null)).toBe("—");
  });
});
