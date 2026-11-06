/** SOL-per-token fill times the SOL/USD price. Missing either side stays unknown. */
export function fillPriceUsd(priceSol: number | null, solUsd: number | null): number | null {
  if (priceSol === null || !(priceSol > 0) || solUsd === null || !(solUsd > 0)) return null;
  return priceSol * solUsd;
}

/** Candle time to attach a mark. Times before the visible history are left off the chart. */
export function markerTime(candles: Array<{ time: number }>, atIso: string | null): number | null {
  if (!atIso || candles.length === 0) return null;
  const at = Math.floor(new Date(atIso).getTime() / 1000);
  if (!Number.isFinite(at)) return null;
  const first = candles[0]!.time;
  if (at < first) return null;
  let snapped = first;
  for (const candle of candles) {
    if (candle.time <= at) snapped = candle.time;
    else break;
  }
  return snapped;
}
