import { describe, expect, it } from "vitest";
import { priceImpactRefusal } from "./impact";

describe("priceImpactRefusal", () => {
  it("allows the limit itself and refuses anything above it", () => {
    expect(priceImpactRefusal(0, 10)).toBeNull();
    expect(priceImpactRefusal(10, 10)).toBeNull();
    expect(priceImpactRefusal(10.01, 10)).toBe("price impact too high");
  });

  it("refuses an unknown impact", () => {
    expect(priceImpactRefusal(null, 10)).toBe("price impact unknown");
    expect(priceImpactRefusal(Number.NaN, 10)).toBe("price impact unknown");
  });
});
