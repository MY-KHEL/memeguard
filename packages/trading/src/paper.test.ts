import { describe, expect, it } from "vitest";
import { applyAddOnBuy, averageEntry, fillBuy, fillSell, tokensForPct } from "./paper";

describe("paper fills", () => {
  it("uses the quoted out-amount so impact is in the fill price", () => {
    const fill = fillBuy({ solIn: 1, tokensOut: 800, priceImpactPct: 2.5 });
    expect(fill.solSpent).toBe(1);
    expect(fill.tokensReceived).toBe(800);
    expect(fill.fillPriceSol).toBe(1 / 800);
    expect(fill.priceImpactPct).toBe(2.5);
  });

  it("realizes sell PnL against remaining cost", () => {
    const buy = fillBuy({ solIn: 2, tokensOut: 1000, priceImpactPct: 0 });
    const sell = fillSell({ tokensIn: 400, solOut: 1.2, priceImpactPct: 1 }, buy.tokensReceived, buy.solSpent);
    expect(sell.remainingCostSol).toBeCloseTo(1.2);
    expect(sell.realizedPnlSol).toBeCloseTo(0.4);
  });

  it("averages an add-on buy", () => {
    const first = fillBuy({ solIn: 2, tokensOut: 1000, priceImpactPct: null });
    const second = fillBuy({ solIn: 1, tokensOut: 400, priceImpactPct: null });
    const pos = applyAddOnBuy(first.tokensReceived, first.solSpent, second);
    expect(pos.remainingTokens).toBe(1400);
    expect(pos.remainingCostSol).toBe(3);
    expect(pos.averagePriceSol).toBeCloseTo(3 / 1400);
  });

  it("refuses a sell larger than remaining tokens", () => {
    expect(() => fillSell({ tokensIn: 2, solOut: 1, priceImpactPct: null }, 1, 1)).toThrow(/exceeds/);
  });
});

describe("tokensForPct", () => {
  it("rounds down to the token's smallest unit and leaves nothing at 100%", () => {
    expect(tokensForPct(562_795.872333, 1, 6)).toBeCloseTo(5_627.958723, 6);
    expect(tokensForPct(562_795.872333, 90, 6)).toBeLessThanOrEqual(562_795.872333 * 0.9);
    expect(tokensForPct(562_795.872333, 100, 6)).toBe(562_795.872333);
    expect(tokensForPct(0.000001, 50, 6)).toBe(0);
  });
  it("refuses anything that is not a whole percent from 1 to 100", () => {
    for (const pct of [0, 101, -5, 12.5, Number.NaN]) expect(tokensForPct(100, pct, 6)).toBe(0);
  });
});

describe("averageEntry", () => {
  it("weights by tokens", () => {
    expect(averageEntry({ tokens: 100, price: 1 }, { tokens: 300, price: 2 })).toBeCloseTo(1.75);
  });
  it("uses the known price when the other is missing", () => {
    expect(averageEntry({ tokens: 100, price: 0 }, { tokens: 1, price: 2 })).toBe(2);
    expect(averageEntry({ tokens: 100, price: 1 }, { tokens: 1, price: 0 })).toBe(1);
  });
});
