import { effectiveMaxPct, type LimitViolation, type ResolvedLimits } from "@meme-guard/trading";
import type { ScoreBand } from "@meme-guard/shared-types";

export type SizeCapReason = "low_mcap" | "per_coin" | "high_risk" | "missing_mcap";

export interface PaperSizeAllowance {
  maxPct: number;
  /** The most this coin may hold, counted at cost. */
  capSol: number;
  /** What can still be added, within paper cash. */
  maxSol: number;
  /** A little under maxSol, so a small price move before the fill does not refuse it. */
  suggestedSol: number;
  reason: SizeCapReason;
}

interface SizeInput {
  limits: ResolvedLimits;
  /** Paper cash plus open positions, the total the server measures against. */
  equitySol: number;
  paperCashSol: number;
  /** Cost of what is already held in this coin. */
  heldCostSol: number;
  marketCapUsd: number | null;
  scoreBand: ScoreBand | null;
}

const SUGGESTED_SHARE = 0.99;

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

/** Tightest size this coin allows. Unknown market cap uses the low-mcap cap. */
export function paperSizeAllowance(input: SizeInput): PaperSizeAllowance {
  const known = input.marketCapUsd !== null && Number.isFinite(input.marketCapUsd);
  const low = !known || input.marketCapUsd! < input.limits.lowMcapUsd;
  const { maxPct } = effectiveMaxPct(
    { mint: "size-note", sizeSol: 0, marketCapUsd: input.marketCapUsd, scoreBand: input.scoreBand },
    input.limits,
  );
  const withoutHigh = low ? Math.min(input.limits.maxPctPerCoin, input.limits.maxPctLowMcap) : input.limits.maxPctPerCoin;
  const highTighter = input.scoreBand === "HIGH" && maxPct < withoutHigh;
  const reason: SizeCapReason = highTighter ? "high_risk" : !known ? "missing_mcap" : low ? "low_mcap" : "per_coin";
  const capSol = input.equitySol * (maxPct / 100);
  const room = Math.min(capSol - input.heldCostSol, input.paperCashSol);
  return { maxPct, capSol, maxSol: floorSol(room), suggestedSol: floorSol(room * SUGGESTED_SHARE), reason };
}

/** Standing note under the size field: what this coin allows, and any lock that blocks a buy. */
export function sizeCapNote(input: SizeInput & { dailyLossLocked: boolean; cooldownUntil: string | null; now?: Date }): string {
  const allowance = paperSizeAllowance(input);
  const limit = `you can hold up to ${pctText(allowance.maxPct)}% of your paper money in it: ${allowance.capSol.toFixed(2)} SOL.`;
  const line = usdText(input.limits.lowMcapUsd);
  const why =
    allowance.reason === "high_risk"
      ? "This coin is rated HIGH risk"
      : allowance.reason === "missing_mcap"
        ? "This coin's market value is unknown"
        : allowance.reason === "low_mcap"
          ? `This coin is small (under ${line} market cap)`
          : `This coin is worth ${line} or more`;
  const held =
    input.heldCostSol > 0
      ? ` You already hold ${input.heldCostSol.toFixed(2)} SOL, so you ${allowance.suggestedSol > 0 ? `can add up to ${allowance.maxSol.toFixed(2)} SOL` : "can't add more"}.`
      : "";
  const size = `${why}, so ${limit}${held} You can change this in Settings.`;
  const now = input.now ?? new Date();
  if (input.dailyLossLocked) {
    return `${size} Daily-loss lock is on. New paper buys wait until the next UTC day.`;
  }
  if (input.cooldownUntil && new Date(input.cooldownUntil).getTime() > now.getTime()) {
    return `${size} A losing close blocks new paper buys until ${utcStamp(input.cooldownUntil)}.`;
  }
  return size;
}

/** "This buy would make it 3.9% of your paper money. The limit for a small coin is 2%." */
function sizeRefusal(value: unknown, threshold: unknown, kind: string): string {
  const total = typeof value === "number" && Number.isFinite(value) ? `This buy would make this coin ${pctText(value)}% of your paper money. ` : "";
  return `${total}The limit for ${kind} is ${threshold}%, counting what you already hold. Buy less, or change the limit in Settings.`;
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
      return sizeRefusal(fail.value, threshold, "a small coin or one with an unknown market cap");
    case "max_pct_per_coin":
      return sizeRefusal(fail.value, threshold, "one coin");
    case "high_risk_max_pct":
      return sizeRefusal(fail.value, threshold, "a HIGH risk coin");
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
