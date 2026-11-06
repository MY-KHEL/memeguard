/** Realized return vs original invested SOL. Zero size stays unknown (not 0%). */
export function realizedReturnPct(realizedSol: number | null, investedSol: number): number | null {
  if (realizedSol === null || !Number.isFinite(realizedSol) || !(investedSol > 0)) return null;
  return (realizedSol / investedSol) * 100;
}
