import { describe, expect, it } from "vitest";
import type { TokenCandle, TokenTick } from "@meme-guard/shared-types";
import { activeCandle } from "./live-price";

const at = (ms: number) => new Date(1_767_000_000_000 + ms).toISOString();
const candle = { close: 2, ts: at(0) } as TokenCandle;
const tick = (ms: number, priceUsd: number | null = 1) => ({ priceUsd, ts: at(ms) }) as TokenTick;

describe("activeCandle", () => {
  it("keeps the candle up to five seconds of silence, then hands over to the tick", () => {
    expect(activeCandle(candle, tick(5_000))).toBe(candle);
    expect(activeCandle(candle, tick(5_001))).toBeNull();
  });
  it("keeps an old candle when there is no price to replace it", () => {
    expect(activeCandle(candle, undefined)).toBe(candle);
    expect(activeCandle(candle, tick(60_000, null))).toBe(candle);
  });
  it("is null without a candle", () => {
    expect(activeCandle(undefined, tick(0))).toBeNull();
  });
});
