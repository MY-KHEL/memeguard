import { describe, expect, it } from "vitest";
import { liveMark } from "./live-mark";

const position = {
  remainingTokens: 100,
  remainingCostSol: 1,
  entryPriceUsd: 1,
  markPriceUsd: 1,
  markValueSol: 1,
  unrealizedPnlSol: 0,
  unrealizedPct: 0,
};

describe("liveMark", () => {
  it("reprices profit and loss from the latest tick", () => {
    const up = liveMark(position, 1.5);
    expect(up.unrealizedPnlSol).toBeCloseTo(0.5);
    expect(up.unrealizedPct).toBeCloseTo(50);
    const down = liveMark(position, 0.5);
    expect(down.unrealizedPnlSol).toBeCloseTo(-0.5);
    expect(down.unrealizedPct).toBeCloseTo(-50);
  });

  it("keeps the server mark when no tick has arrived", () => {
    expect(liveMark(position, null).unrealizedPct).toBe(0);
  });
});
