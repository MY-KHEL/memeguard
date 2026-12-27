import { describe, expect, it } from "vitest";
import { resolveLimits } from "@meme-guard/trading";
import { limitRefusal, paperSizeAllowance, sizeCapNote } from "./size-note";

const limits = resolveLimits(undefined);
const now = new Date("2026-10-30T23:00:00.000Z");

describe("paperSizeAllowance", () => {
  it("caps a coin under the low-mcap line at 2% and rounds down", () => {
    const atStart = paperSizeAllowance({ limits, paperCashSol: 50, marketCapUsd: 50_000, scoreBand: "LOWER_RISK" });
    expect(atStart.maxPct).toBe(2);
    expect(atStart.maxSol).toBe(1);
    expect(atStart.reason).toBe("low_mcap");

    const afterLoss = paperSizeAllowance({ limits, paperCashSol: 49.9, marketCapUsd: 50_000, scoreBand: "LOWER_RISK" });
    expect(afterLoss.maxSol).toBe(0.99);
  });

  it("uses the wider per-coin cap at or above the line", () => {
    const wide = paperSizeAllowance({ limits, paperCashSol: 50, marketCapUsd: 600_000, scoreBand: "MEDIUM" });
    expect(wide.reason).toBe("per_coin");
    expect(wide.maxSol).toBe(2.5);
  });

  it("uses the low-mcap cap when market cap is missing", () => {
    const missing = paperSizeAllowance({ limits, paperCashSol: 50, marketCapUsd: null, scoreBand: null });
    expect(missing.reason).toBe("missing_mcap");
    expect(missing.maxPct).toBe(limits.maxPctLowMcap);
  });

  it("names HIGH risk only when that cap is tighter", () => {
    const tighter = paperSizeAllowance({
      limits: { ...limits, highRiskMaxPct: 1 },
      paperCashSol: 50,
      marketCapUsd: 600_000,
      scoreBand: "HIGH",
    });
    expect(tighter.reason).toBe("high_risk");
    expect(tighter.maxSol).toBe(0.5);

    const same = paperSizeAllowance({ limits, paperCashSol: 50, marketCapUsd: 50_000, scoreBand: "HIGH" });
    expect(same.reason).toBe("low_mcap");
  });
});

describe("sizeCapNote", () => {
  it("says why the size is capped and when a cooldown still blocks buys", () => {
    const note = sizeCapNote({
      limits,
      paperCashSol: 49.9,
      marketCapUsd: 50_000,
      scoreBand: "LOWER_RISK",
      dailyLossLocked: false,
      cooldownUntil: "2026-10-30T23:09:00.000Z",
      now,
    });
    expect(note).toContain("under");
    expect(note).toContain("0.99 SOL");
    expect(note).toContain("2026-10-30 23:09 UTC");
  });

  it("says buys wait until the next UTC day when the daily-loss lock is on", () => {
    const note = sizeCapNote({
      limits,
      paperCashSol: 50,
      marketCapUsd: 50_000,
      scoreBand: "LOWER_RISK",
      dailyLossLocked: true,
      cooldownUntil: null,
      now,
    });
    expect(note).toContain("next UTC day");
  });
});

describe("limitRefusal", () => {
  it("turns the first failing rule into a sentence", () => {
    expect(
      limitRefusal(
        [
          { rule: "max_pct_per_coin", value: 2, threshold: 2, result: "pass" },
          { rule: "max_pct_low_mcap", value: 2.01, threshold: 2, result: "fail" },
        ],
        "limit",
      ),
    ).toBe("This coin is under the low market-cap line, so size is capped at 2%.");

    expect(
      limitRefusal([{ rule: "cooldown_after_loss", value: now.toISOString(), threshold: "2026-10-30T23:09:00.000Z", result: "fail" }], "limit"),
    ).toContain("2026-10-30 23:09 UTC");
  });

  it("keeps a non-limit error when there is no violation list", () => {
    expect(limitRefusal(undefined, "no route")).toBe("no route");
  });
});

describe("limitRefusal", () => {
  it("explains a refused price impact, known or unknown", () => {
    const rule = { rule: "price_impact", threshold: 10, result: "fail" };
    expect(limitRefusal([{ ...rule, value: 12 }], "limit")).toBe("Price impact is above 10%.");
    expect(limitRefusal([{ ...rule, value: null }], "limit")).toBe("Price impact is unknown, so this buy is not allowed.");
  });
});
