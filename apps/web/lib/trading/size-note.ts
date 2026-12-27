import { effectiveMaxPct, type LimitViolation, type ResolvedLimits } from "@meme-guard/trading";
import type { ScoreBand } from "@meme-guard/shared-types";

export type SizeCapReason = "low_mcap" | "per_coin" | "high_risk" | "missing_mcap";

export interface PaperSizeAllowance {
  maxPct: number;
  maxSol: number;
  reason: SizeCapReason;
}

function floorSol(value: number): number {
  if (!(value > 0) || !Number.isFinite(value)) return 0;
  return Math.floor(value * 100 + 1e-9) / 100;
}

function pctText(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function usdText(value: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(value);
}

function utcStamp(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

/** Tightest size this coin allows, from paper cash. Unknown market cap uses the low-mcap cap. */
export function paperSizeAllowance(input: {
  limits: ResolvedLimits;
  paperCashSol: number;
  marketCapUsd: number | null;
  scoreBand: ScoreBand | null;
}): PaperSizeAllowance {
  const known = input.marketCapUsd !== null && Number.isFinite(input.marketCapUsd);
  const low = !known || input.marketCapUsd! < input.limits.lowMcapUsd;
  const { maxPct } = effectiveMaxPct(
    {
      mint: "size-note",
      sizeSol: 0,
      marketCapUsd: known ? input.marketCapUsd : 0,
      scoreBand: input.scoreBand,
    },
    input.limits,
  );
  const withoutHigh = low ? Math.min(input.limits.maxPctPerCoin, input.limits.maxPctLowMcap) : input.limits.maxPctPerCoin;
  const highTighter = input.scoreBand === "HIGH" && maxPct < withoutHigh;
  const reason: SizeCapReason = highTighter ? "high_risk" : !known ? "missing_mcap" : low ? "low_mcap" : "per_coin";
  return {
    maxPct,
    maxSol: floorSol(input.paperCashSol * (maxPct / 100)),
    reason,
  };
}

/** Standing note under the size field: what this coin allows, and any lock that blocks a buy. */
export function sizeCapNote(input: {
  limits: ResolvedLimits;
  paperCashSol: number;
  marketCapUsd: number | null;
  scoreBand: ScoreBand | null;
  dailyLossLocked: boolean;
  cooldownUntil: string | null;
  now?: Date;
}): string {
  const allowance = paperSizeAllowance(input);
  const pct = pctText(allowance.maxPct);
  const sol = `${allowance.maxSol.toFixed(2)} SOL`;
  const line = usdText(input.limits.lowMcapUsd);
  const size =
    allowance.reason === "high_risk"
      ? `HIGH risk tightens the cap to ${pct}% of paper cash: ${sol}.`
      : allowance.reason === "missing_mcap"
        ? `Market cap is missing, so the tighter cap applies: ${pct}% of paper cash, ${sol}.`
        : allowance.reason === "low_mcap"
          ? `This coin is under ${line} market cap, so the cap is ${pct}% of paper cash: ${sol}.`
          : `This coin is at or above ${line} market cap, so the cap is ${pct}% of paper cash: ${sol}.`;
  const now = input.now ?? new Date();
  if (input.dailyLossLocked) {
    return `${size} Daily-loss lock is on. New paper buys wait until the next UTC day.`;
  }
  if (input.cooldownUntil && new Date(input.cooldownUntil).getTime() > now.getTime()) {
    return `${size} A losing close blocks new paper buys until ${utcStamp(input.cooldownUntil)}.`;
  }
  return size;
}

function isViolation(value: unknown): value is LimitViolation {
  return typeof value === "object" && value !== null && "rule" in value && "result" in value;
}

/** First failing discipline rule, in a sentence. Keeps the fallback when the payload has no violations. */
export function limitRefusal(detail: unknown, fallback: string): string {
  const violations = Array.isArray(detail) ? detail.filter(isViolation).filter((v) => v.result === "fail") : [];
  const fail = violations[0];
  if (!fail) return fallback === "limit" ? "This buy is outside a discipline cap." : fallback;
  const threshold = fail.threshold;
  switch (fail.rule) {
    case "max_pct_low_mcap":
      return `This coin is under the low market-cap line, so size is capped at ${threshold}%.`;
    case "max_pct_per_coin":
      return `Size is capped at ${threshold}% of paper equity.`;
    case "high_risk_max_pct":
      return `HIGH risk caps size at ${threshold}%.`;
    case "max_open_positions":
      return `Open positions are capped at ${threshold}.`;
    case "daily_loss_lock":
      return "Daily-loss lock is on. New paper buys wait until the next UTC day.";
    case "cooldown_after_loss":
      return `A losing close blocks new paper buys until ${typeof threshold === "string" ? utcStamp(threshold) : "the cooldown ends"}.`;
    case "insufficient_balance":
      return "Size is above the paper cash balance.";
    case "thesis_required":
      return `Why you are buying needs at least ${threshold} characters.`;
    case "sell_reason_required":
      return `What would make you sell needs at least ${threshold} characters.`;
    case "fomo_confirm_required":
      return "This coin is up sharply in the last hour. Confirm the buy to continue.";
    case "price_impact":
      return fail.value === null ? "Price impact is unknown, so this buy is not allowed." : `Price impact is above ${threshold}%.`;
    default:
      return fallback === "limit" ? "This buy is outside a discipline cap." : fallback;
  }
}
