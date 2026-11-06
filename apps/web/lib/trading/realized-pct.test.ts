import { describe, expect, it } from "vitest";
import { realizedReturnPct } from "./realized-pct";

describe("realizedReturnPct", () => {
  it("returns percent vs invested SOL", () => {
    expect(realizedReturnPct(0.1, 1)).toBeCloseTo(10);
    expect(realizedReturnPct(-0.05, 1)).toBeCloseTo(-5);
  });

  it("stays unknown when size or realized is missing", () => {
    expect(realizedReturnPct(null, 1)).toBeNull();
    expect(realizedReturnPct(0.1, 0)).toBeNull();
    expect(realizedReturnPct(Number.NaN, 1)).toBeNull();
  });
});
