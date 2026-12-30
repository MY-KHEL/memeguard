import type { TokenCandle, TokenTick } from "@meme-guard/shared-types";

/** After this much silence from the candle feed, our own per-second price takes over. */
export const CANDLE_SILENCE_MS = 5_000;

/** The live candle while its feed is active. Null when it is missing or has gone quiet. */
export function activeCandle(candle: TokenCandle | null | undefined, tick: TokenTick | null | undefined): TokenCandle | null {
  if (!candle) return null;
  if (!tick || tick.priceUsd === null) return candle;
  return Date.parse(tick.ts) - Date.parse(candle.ts) > CANDLE_SILENCE_MS ? null : candle;
}
