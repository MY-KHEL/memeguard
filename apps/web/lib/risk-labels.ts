/**
 * Presentation labels for risk report rules and score factors.
 * Machine ids stay in the API; the UI shows these titles to readers.
 */

const RULE_LABELS: Record<string, string> = {
  mint_authority_revoked: "Mint authority revoked",
  freeze_authority_revoked: "Freeze authority revoked",
  liquidity_locked_or_burned: "Liquidity locked or burned",
  sell_simulation: "Sell simulation",
  largest_non_lp_holder: "Largest non-LP holder",
  fresh_wallets: "Fresh wallets in top holders",
  same_source_funded: "Same-source funded holders",
  bundled_cluster: "Bundled holder cluster",
  creator_prior_rugs: "Creator prior rugs",
  honeypot_pattern: "Honeypot chart pattern",
  min_liquidity: "Minimum liquidity",
  volume_vs_mcap: "Volume vs market cap",
  recent_activity: "Recent trading activity",
  social_decision_hooks: "Social manipulation check",
};

const FACTOR_LABELS: Record<string, string> = {
  liquidity_depth_vs_mcap: "Liquidity depth vs market cap",
  volume_vs_mcap: "Volume vs market cap",
  holder_distribution: "Holder distribution",
  fees_paid_vs_mcap: "Fees paid vs market cap",
  dev_behavior: "Developer behavior",
  chart_authenticity: "Chart authenticity",
  narrative_crowding: "Narrative crowding",
  social_legitimacy: "Social legitimacy",
};

const RESULT_LABELS: Record<string, string> = {
  pass: "Pass",
  fail: "Fail",
  unverified: "Unverified",
};

const SOURCE_LABELS: Record<string, string> = {
  helius: "Helius",
  birdeye: "Birdeye",
  rugcheck: "RugCheck",
  jupiter: "Jupiter",
  dexscreener: "DexScreener",
  geckoterminal: "GeckoTerminal",
  coingecko: "CoinGecko",
  mindshare: "Mindshare",
  x: "X",
};

/** Percent-style rules: show a trailing % on numeric value/threshold. */
const PERCENT_RULES = new Set([
  "liquidity_locked_or_burned",
  "sell_simulation",
  "largest_non_lp_holder",
  "bundled_cluster",
  "honeypot_pattern",
]);

const COUNT_RULES = new Set(["fresh_wallets", "same_source_funded", "creator_prior_rugs"]);

const SOL_RULES = new Set(["min_liquidity"]);

const RATIO_RULES = new Set(["volume_vs_mcap"]);

export function humanizeSnake(id: string): string {
  return id
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .replace(/\bLp\b/g, "LP")
    .replace(/\bVs\b/g, "vs")
    .replace(/\bMcap\b/g, "market cap");
}

export function ruleLabel(rule: string): string {
  return RULE_LABELS[rule] ?? humanizeSnake(rule);
}

export function factorLabel(factor: string): string {
  return FACTOR_LABELS[factor] ?? humanizeSnake(factor);
}

export function resultLabel(result: string): string {
  return RESULT_LABELS[result] ?? humanizeSnake(result);
}

export function sourceLabel(source: string): string {
  return SOURCE_LABELS[source.toLowerCase()] ?? source;
}

export function bandLabel(band: string): string {
  return band.replace(/_/g, " ");
}

function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `${trimZeros((n / 1_000_000).toFixed(2))}M`;
  if (abs >= 10_000) return n.toLocaleString("en-US", { maximumFractionDigits: 0 });
  if (Number.isInteger(n)) return String(n);
  if (abs >= 100) return trimZeros(n.toFixed(1));
  if (abs >= 1) return trimZeros(n.toFixed(2));
  return trimZeros(n.toFixed(4)) || "0";
}

function trimZeros(s: string): string {
  return s.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}

export function formatRiskCell(
  rule: string,
  value: string | number | boolean | null,
  role: "value" | "threshold" = "value",
): string {
  if (value === null) return "—";
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (typeof value === "string") {
    if (value === "revoked") return "revoked";
    if (value === "bonding_curve") return "on bonding curve";
    if (value === "disabled") return "rule off";
    if (value === "no_quote" || value === "no_route") return "no sell route";
    if (value === "error") return "quote error";
    return value.replace(/_/g, " ");
  }

  if (PERCENT_RULES.has(rule)) return `${formatNumber(value)}%`;
  if (SOL_RULES.has(rule)) return `${formatNumber(value)} SOL`;
  if (RATIO_RULES.has(rule)) return `${formatNumber(value)}×`;
  if (COUNT_RULES.has(rule)) return formatNumber(value);
  if (rule === "recent_activity") return `$${formatNumber(value)}`;
  void role;
  return formatNumber(value);
}
