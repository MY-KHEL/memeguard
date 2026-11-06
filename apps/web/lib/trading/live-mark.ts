export function pnlClass(value: number | null): string {
  if (value === null || !Number.isFinite(value) || value === 0) return "text-muted-foreground";
  return value > 0 ? "text-emerald-700 dark:text-emerald-400" : "text-rose-700 dark:text-rose-400";
}

/** Reprice an open position from a live USD tick. SOL PnL scales the last server mark. */
export function liveMark(
  position: {
    remainingTokens: number;
    remainingCostSol: number;
    entryPriceUsd: number;
    markPriceUsd: number | null;
    markValueSol: number | null;
    unrealizedPnlSol: number | null;
    unrealizedPct: number | null;
  },
  priceUsd: number | null,
): { priceUsd: number | null; unrealizedPnlSol: number | null; unrealizedPct: number | null } {
  const px = priceUsd ?? position.markPriceUsd;
  if (px === null || !(px > 0)) {
    return { priceUsd: px, unrealizedPnlSol: position.unrealizedPnlSol, unrealizedPct: position.unrealizedPct };
  }
  if (position.markPriceUsd && position.markPriceUsd > 0 && position.markValueSol !== null) {
    const markValueSol = (px / position.markPriceUsd) * position.markValueSol;
    const unrealizedPnlSol = markValueSol - position.remainingCostSol;
    return {
      priceUsd: px,
      unrealizedPnlSol,
      unrealizedPct: position.remainingCostSol > 0 ? (unrealizedPnlSol / position.remainingCostSol) * 100 : null,
    };
  }
  if (position.entryPriceUsd > 0) {
    return {
      priceUsd: px,
      unrealizedPnlSol: position.unrealizedPnlSol,
      unrealizedPct: ((px - position.entryPriceUsd) / position.entryPriceUsd) * 100,
    };
  }
  return { priceUsd: px, unrealizedPnlSol: position.unrealizedPnlSol, unrealizedPct: position.unrealizedPct };
}
