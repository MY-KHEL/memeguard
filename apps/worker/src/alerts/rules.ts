import type { AlertPrefs } from "@meme-guard/shared-types";
import { dailyLossPct } from "@meme-guard/trading";

/** What to tell one user. Pure: the worker loads the data and sends the result. */

export interface Alert {
  type: "pass_coin" | "stop_hit" | "ladder_hit" | "verdict_blocked" | "daily_loss";
  /** One notification per user and key, ever. */
  dedupKey: string;
  payload: Record<string, unknown> & { title: string; body: string; urgent: boolean };
}

export interface HeldPosition {
  id: string;
  userId: string;
  mint: string;
  mode: "paper" | "live";
  symbol: string | null;
  priceUsd: number | null;
  entryPriceUsd: number;
  stopPriceUsd: number | null;
  ladder: number[];
  /**
   * First BLOCKED report since the coin last passed, or null when it is not BLOCKED.
   * UNVERIFIED in between is missing data, not a new flip.
   */
  blockedSinceReportId: number | null;
}

export interface PassingCoin {
  mint: string;
  symbol: string | null;
  score: number;
  reportedAt: Date;
}

export function passAlerts(coins: PassingCoin[], prefs: AlertPrefs, userCreatedAt: Date): Alert[] {
  if (!prefs.passCoins) return [];
  return coins
    .filter((coin) => coin.score >= prefs.passScoreMin && coin.reportedAt >= userCreatedAt)
    .map((coin) => ({
      type: "pass_coin",
      dedupKey: `pass:${coin.mint}`,
      payload: {
        title: `PASS ${coin.symbol ?? "token"}`,
        body: `Score ${coin.score}. Paper only until you review the risk card.`,
        mint: coin.mint,
        score: coin.score,
        urgent: false,
      },
    }));
}

export function positionAlerts(position: HeldPosition, prefs: AlertPrefs): Alert[] {
  const { id: positionId, mint, priceUsd: price } = position;
  const name = `${position.symbol ?? "position"} (${position.mode})`;
  const alerts: Alert[] = [];

  if (prefs.stops && price !== null) {
    if (position.stopPriceUsd !== null && price <= position.stopPriceUsd) {
      alerts.push({
        type: "stop_hit",
        dedupKey: `stop:${positionId}`,
        payload: {
          title: `Stop hit on ${name}`,
          body: "Thin liquidity can slip. Review the exit plan before selling.",
          positionId,
          mint,
          urgent: true,
        },
      });
    }
    for (const multiple of position.ladder) {
      if (!(position.entryPriceUsd > 0) || price < position.entryPriceUsd * multiple) continue;
      alerts.push({
        type: "ladder_hit",
        dedupKey: `ladder:${positionId}:${multiple}`,
        payload: {
          title: `${multiple}x ladder on ${name}`,
          body: "A scale-out level was reached. Stops on thin books can fail.",
          positionId,
          mint,
          multiple,
          urgent: false,
        },
      });
    }
  }

  if (prefs.verdictChange && position.blockedSinceReportId !== null) {
    alerts.push({
      type: "verdict_blocked",
      dedupKey: `verdict:${positionId}:${position.blockedSinceReportId}`,
      payload: {
        title: `${name} is now BLOCKED`,
        body: "A coin you hold failed a risk rule. Open the risk card to see which one, then decide whether to sell.",
        positionId,
        mint,
        urgent: true,
      },
    });
  }
  return alerts;
}

export function dailyLossAlert(
  opts: { equitySol: number; startEquitySol: number; limitPct: number; day: string; userId: string },
  prefs: AlertPrefs,
): Alert | null {
  const lossPct = dailyLossPct(opts.startEquitySol, opts.equitySol);
  if (!prefs.dailyLoss || lossPct < opts.limitPct) return null;
  return {
    type: "daily_loss",
    dedupKey: `daily_loss:${opts.userId}:${opts.day}`,
    payload: {
      title: "Daily loss lock",
      body: `Paper total is down ${lossPct.toFixed(1)}% today. New buys are blocked until the next UTC day. Selling stays open.`,
      urgent: true,
    },
  };
}
