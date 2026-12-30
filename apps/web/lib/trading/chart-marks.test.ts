import { describe, expect, it } from "vitest";
import { fillPriceUsd, keptRange, markerTime } from "./chart-marks";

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

describe("keptRange", () => {
  const bars = (from: number, count: number) => Array.from({ length: count }, (_, i) => ({ time: from + i }));

  it("stays at the edge when the newest candle is in view", () => {
    expect(keptRange(bars(0, 100), bars(0, 101), { from: 50, to: 103 })).toEqual({ from: 51, to: 104 });
  });
  it("keeps the same candles in view when scrolled back", () => {
    // Two old candles dropped off and two new ones arrived.
    expect(keptRange(bars(0, 100), bars(2, 100), { from: 20, to: 40 })).toEqual({ from: 18, to: 38 });
  });
  it("gives up when the histories do not overlap", () => {
    expect(keptRange(bars(0, 10), bars(500, 10), { from: 0, to: 9 })).toBeNull();
  });
});
