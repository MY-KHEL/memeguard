import { realizedReturnPct } from "./realized-pct";

const round2 = (value: number) => Math.round(value * 100) / 100;
const signed = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(2)}%`;

function costText(name: "buying" | "selling", pct: number): string {
  if (pct >= 0) return `cost of ${name} ${signed(-pct)}`;
  return `${name === "buying" ? "bought below" : "sold above"} the market price ${signed(-pct)}`;
}

/**
 * Why the result differs from the market: the market's move, less the cost of buying and selling
 * (price impact and fees). The rounded numbers always add up. Null when the trade was saved
 * without its market prices.
 */
export function resultBreakdown(position: {
  realizedPnlSol: number | null;
  sellingCostSol: number | null;
  sizeSol: number;
  entryPriceUsd: number;
  entryMarketPriceUsd: number | null;
}): string | null {
  const got = realizedReturnPct(position.realizedPnlSol, position.sizeSol);
  const selling = realizedReturnPct(position.sellingCostSol, position.sizeSol);
  if (got === null || selling === null || position.entryMarketPriceUsd === null || !(position.entryPriceUsd > 0)) return null;
  const gotShown = round2(got);
  const sellShown = round2(selling);
  const buyShown = round2((1 - position.entryMarketPriceUsd / position.entryPriceUsd) * 100);
  const move = round2(gotShown + sellShown + buyShown);
  return `Market move ${signed(move)} · ${costText("buying", buyShown)} · ${costText("selling", sellShown)} · you got ${signed(gotShown)}`;
}

/** Percent of the tokens bought that are still held. */
export function leftPct(position: { remainingTokens: number; boughtTokens: number }): number | null {
  return position.boughtTokens > 0 ? Math.min(100, (position.remainingTokens / position.boughtTokens) * 100) : null;
}

/** A failed buy or sell in plain words. Null when the code is not one of ours. */
export function tradeFailureText(code: string, side: "buy" | "sell"): string | null {
  const nothing = side === "buy" ? "Nothing was bought." : "Nothing was sold.";
  switch (code) {
    case "quote unavailable":
      return `The price service is slow right now. ${nothing} Try again.`;
    case "no route":
      return `No exchange can fill this ${side} at the moment. ${nothing}`;
    case "position changed":
      return `This position changed while the price was being checked. ${nothing} Try again.`;
    case "position not open":
      return "This position is already closed.";
    case "report_stale":
      return `The safety report for this coin is too old. ${nothing} Open the coin page to start a new check.`;
    case "not_tradable":
      return `This coin no longer passes the safety checks. ${nothing}`;
    case "decimals unverified":
      return `This coin's token details could not be confirmed. ${nothing} Try again.`;
    default:
      return null;
  }
}
