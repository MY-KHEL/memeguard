import { tradingConfig } from "@meme-guard/trading";
import { reportTradable, type RiskReportRow } from "./execute";

export {
  LIVE_KILL_REDIS_KEY,
  assertLiveAccess,
  isLiveKillSwitchOn,
  parseLiveAllowlist,
  setLiveKillSwitch,
  walletAllowlisted,
  type LiveGateFail,
  type LiveGateOk,
} from "./live-access";

/** Live trades require a PASS report no older than trading-config live.max_report_age_seconds. */
export function reportTradableLive(
  row: RiskReportRow | null,
  now = new Date(),
): ReturnType<typeof reportTradable> {
  const maxAgeMs = tradingConfig.live.max_report_age_seconds * 1000;
  return reportTradable(row, now, maxAgeMs);
}

export function liveMaxOrderSol(): number {
  return tradingConfig.execution.max_order_sol;
}
