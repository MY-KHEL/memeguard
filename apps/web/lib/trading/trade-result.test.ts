import { describe, expect, it } from "vitest";
import { leftPct, resultBreakdown, tradeFailureText } from "./trade-result";

describe("resultBreakdown", () => {
  const paid = { sizeSol: 1, entryPriceUsd: 1, entryMarketPriceUsd: 0.98 };
  it("does not call the cost of trading a market move", () => {
    expect(resultBreakdown({ ...paid, realizedPnlSol: -0.03, sellingCostSol: 0.01 })).toBe(
      "Market move 0.00% · cost of buying −2.00% · cost of selling −1.00% · you got −3.00%",
    );
  });
  it("handles fills better than the market price", () => {
    expect(resultBreakdown({ sizeSol: 1, entryPriceUsd: 1, entryMarketPriceUsd: 1.01, realizedPnlSol: 0.02, sellingCostSol: -0.001 })).toBe(
      "Market move +0.90% · bought below the market price +1.00% · sold above the market price +0.10% · you got +2.00%",
    );
  });
  it("says nothing when the prices were not saved", () => {
    expect(resultBreakdown({ ...paid, realizedPnlSol: 0.1, sellingCostSol: null })).toBeNull();
    expect(resultBreakdown({ ...paid, entryMarketPriceUsd: null, realizedPnlSol: 0.1, sellingCostSol: 0 })).toBeNull();
  });
});

describe("leftPct", () => {
  it("compares with everything bought", () => {
    expect(leftPct({ remainingTokens: 75, boughtTokens: 100 })).toBe(75);
    expect(leftPct({ remainingTokens: 0, boughtTokens: 0 })).toBeNull();
  });
});

describe("tradeFailureText", () => {
  it("says that nothing happened when the price service is slow", () => {
    expect(tradeFailureText("quote unavailable", "sell")).toContain("Nothing was sold.");
    expect(tradeFailureText("something else", "buy")).toBeNull();
  });
});
