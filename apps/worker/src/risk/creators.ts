export function isLiquidityCollapsed(peakUsd: number | null, latestUsd: number | null, dropPct = 90): boolean {
  if (peakUsd === null || latestUsd === null || peakUsd <= 0) return false;
  return ((peakUsd - latestUsd) / peakUsd) * 100 >= dropPct;
}

export function nextPeak(currentPeak: number | null, latestUsd: number | null): number | null {
  if (latestUsd === null) return currentPeak;
  if (currentPeak === null) return latestUsd;
  return Math.max(currentPeak, latestUsd);
}

/** Rugged coins by one creator. Each coin counts once, however often it is checked. */
export function creatorRugCount(opts: { otherRuggedCoins: number; thisCoinRugged: boolean }): number {
  return opts.otherRuggedCoins + (opts.thisCoinRugged ? 1 : 0);
}
