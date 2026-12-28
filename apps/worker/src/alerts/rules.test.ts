import { DEFAULT_ALERT_PREFS } from "@meme-guard/shared-types";
import { describe, expect, it } from "vitest";
import { dailyLossAlert, passAlerts, positionAlerts, type HeldPosition } from "./rules";

const position = (over: Partial<HeldPosition> = {}): HeldPosition => ({
  id: "P1", userId: "U1", mint: "MINT", mode: "paper", symbol: "TST", priceUsd: 1, entryPriceUsd: 1,
  stopPriceUsd: 0.8, ladder: [2, 3], blockedSinceReportId: null, ...over,
});
const keys = (p: HeldPosition, prefs = DEFAULT_ALERT_PREFS) => positionAlerts(p, prefs).map((a) => a.dedupKey);

describe("positionAlerts", () => {
  it("says nothing between the stop and the first ladder step", () => {
    expect(keys(position())).toEqual([]);
  });

  it("fires the stop at and below its price, for live positions too", () => {
    expect(keys(position({ priceUsd: 0.8001 }))).toEqual([]);
    expect(keys(position({ priceUsd: 0.8 }))).toEqual(["stop:P1"]);
    const [live] = positionAlerts(position({ mode: "live", priceUsd: 0.1 }), DEFAULT_ALERT_PREFS);
    expect(live?.payload).toMatchObject({ title: "Stop hit on TST (live)", urgent: true });
  });

  it("fires each ladder step that was reached", () => {
    expect(keys(position({ priceUsd: 1.99 }))).toEqual([]);
    expect(keys(position({ priceUsd: 3 }))).toEqual(["ladder:P1:2", "ladder:P1:3"]);
  });

  it("does not guess without a price or an entry price", () => {
    expect(keys(position({ priceUsd: null }))).toEqual([]);
    expect(keys(position({ entryPriceUsd: 0, priceUsd: 5 }))).toEqual([]);
  });

  it("uses a new key for each position and for each flip to BLOCKED", () => {
    expect(keys(position({ blockedSinceReportId: 7 }))).toEqual(["verdict:P1:7"]);
    expect(keys(position({ blockedSinceReportId: 9 }))).toEqual(["verdict:P1:9"]);
    expect(keys(position({ id: "P2", blockedSinceReportId: 9 }))).toEqual(["verdict:P2:9"]);
  });

  it("respects switched-off alerts", () => {
    const off = { ...DEFAULT_ALERT_PREFS, stops: false, verdictChange: false };
    expect(keys(position({ priceUsd: 0.1, blockedSinceReportId: 7 }), off)).toEqual([]);
  });
});

describe("passAlerts", () => {
  const coin = (score: number, reportedAt: string) => ({ mint: `M${score}`, symbol: "X", score, reportedAt: new Date(reportedAt) });
  const joined = new Date("2026-12-28T10:00:00Z");

  it("skips reports from before the user joined and scores under the minimum", () => {
    const coins = [coin(80, "2026-12-28T09:59:59Z"), coin(70, "2026-12-28T10:00:00Z"), coin(50, "2026-12-28T11:00:00Z"), coin(49, "2026-12-28T11:00:00Z")];
    expect(passAlerts(coins, DEFAULT_ALERT_PREFS, joined).map((a) => a.dedupKey)).toEqual(["pass:M70", "pass:M50"]);
    expect(passAlerts(coins, { ...DEFAULT_ALERT_PREFS, passCoins: false }, joined)).toEqual([]);
  });
});

describe("dailyLossAlert", () => {
  const check = (equitySol: number) =>
    dailyLossAlert({ equitySol, startEquitySol: 50, limitPct: 10, day: "2026-12-28", userId: "U1" }, DEFAULT_ALERT_PREFS);

  it("fires as soon as the limit is reached, once per day", () => {
    expect(check(45.01)).toBeNull();
    expect(check(45)?.dedupKey).toBe("daily_loss:U1:2026-12-28");
  });
});
