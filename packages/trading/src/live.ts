import { tradingConfig } from "./config";

/** Phase 5 helpers. The backend never sees a private key. */
export function liveReportMaxAgeMs(config = tradingConfig): number {
  return config.live.max_report_age_seconds * 1000;
}

export function liveMaxOrderSol(config = tradingConfig): number {
  return config.execution.max_order_sol;
}
