/**
 * Price impact is "percent lost", so higher is worse. Returns why a buy must be
 * refused, or null when it is within the limit. Unknown impact is refused.
 * Never use this to stop a sell: selling is always allowed.
 */
export function priceImpactRefusal(impactPct: number | null, maxPct: number): "price impact unknown" | "price impact too high" | null {
  if (impactPct === null || !Number.isFinite(impactPct)) return "price impact unknown";
  return impactPct > maxPct ? "price impact too high" : null;
}
