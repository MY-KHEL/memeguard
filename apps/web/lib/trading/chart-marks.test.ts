import { describe, expect, it } from "vitest";
import { fillPriceUsd, markerTime } from "./chart-marks";

describe("fillPriceUsd", () => {
  it("converts a SOL fill into USD per token", () => {
    expect(fillPriceUsd(0.000002, 150)).toBeCloseTo(0.0003);
  });

  it("stays unknown when the SOL price is missing", () => {
    expect(fillPriceUsd(0.000002, null)).toBeNull();
  });
});

describe("markerTime", () => {
  const candles = [{ time: 100 }, { time: 160 }, { time: 220 }];

  it("snaps a fill onto the candle that contains it", () => {
    expect(markerTime(candles, new Date(180_000).toISOString())).toBe(160);
  });

  it("skips a fill that is older than the chart", () => {
    expect(markerTime(candles, new Date(50_000).toISOString())).toBeNull();
  });
});
