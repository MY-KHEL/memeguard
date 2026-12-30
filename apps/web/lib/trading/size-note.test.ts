import { describe, expect, it } from "vitest";
import { resolveLimits } from "@meme-guard/trading";
import { limitRefusal, paperSizeAllowance, sizeCapNote } from "./size-note";

const limits = resolveLimits(undefined);
const now = new Date("2026-10-30T23:00:00.000Z");

describe("paperSizeAllowance", () => {
  it("caps a coin under the low-mcap line at 2% and rounds down", () => {
    const atStart = paperSizeAllowance({ limits, equitySol: 50, paperCashSol: 50, heldCostSol: 0, marketCapUsd: 50_000, scoreBand: "LOWER_RISK" });
    expect(atStart.maxPct).toBe(2);
    expect(atStart.maxSol).toBe(1);
    expect(atStart.reason).toBe("low_mcap");

    const afterLoss = paperSizeAllowance({ limits, equitySol: 49.9, paperCashSol: 49.9, heldCostSol: 0, marketCapUsd: 50_000, scoreBand: "LOWER_RISK" });
    expect(afterLoss.maxSol).toBe(0.99);
  });

  it("uses the wider per-coin cap at or above the line", () => {
    const wide = paperSizeAllowance({ limits, equitySol: 50, paperCashSol: 50, heldCostSol: 0, marketCapUsd: 600_000, scoreBand: "MEDIUM" });
    expect(wide.reason).toBe("per_coin");
    expect(wide.maxSol).toBe(2.5);
  });

  it("uses the low-mcap cap when market cap is missing", () => {
    const missing = paperSizeAllowance({ limits, equitySol: 50, paperCashSol: 50, heldCostSol: 0, marketCapUsd: null, scoreBand: null });
    expect(missing.reason).toBe("missing_mcap");
    expect(missing.maxPct).toBe(limits.maxPctLowMcap);
  });

  it("names HIGH risk only when that cap is tighter", () => {
    const tighter = paperSizeAllowance({
      limits: { ...limits, highRiskMaxPct: 1 },
      equitySol: 50, paperCashSol: 50, heldCostSol: 0,
      marketCapUsd: 600_000,
      scoreBand: "HIGH",
    });
    expect(tighter.reason).toBe("high_risk");
    expect(tighter.maxSol).toBe(0.5);

    const same = paperSizeAllowance({ limits, equitySol: 50, paperCashSol: 50, heldCostSol: 0, marketCapUsd: 50_000, scoreBand: "HIGH" });
    expect(same.reason).toBe("low_mcap");
  });
});

describe("paperSizeAllowance with a position", () => {
  const held = { limits, equitySol: 51, paperCashSol: 50, marketCapUsd: 108_000, scoreBand: "MEDIUM" as const };

  it("subtracts what is already held", () => {
    const half = paperSizeAllowance({ ...held, heldCostSol: 0.52 });
    expect(half.maxSol).toBe(0.5);
    expect(half.suggestedSol).toBe(0.49);
  });

  it("offers nothing at the cap and says why", () => {
    const full = { ...held, heldCostSol: 1.02 };
    expect(paperSizeAllowance(full).suggestedSol).toBe(0);
    const note = sizeCapNote({ ...full, dailyLossLocked: false, cooldownUntil: null, now });
    expect(note).toContain("You already hold 1.02 SOL, so you can't add more.");
    expect(note).toContain("Settings");
  });

  it("never offers more than the paper cash", () => {
    expect(paperSizeAllowance({ ...held, equitySol: 500, paperCashSol: 3, heldCostSol: 0 }).maxSol).toBe(3);
  });
});

describe("sizeCapNote", () => {
  it("says why the size is capped and when a cooldown still blocks buys", () => {
    const note = sizeCapNote({
      limits,
      equitySol: 49.9, paperCashSol: 49.9, heldCostSol: 0,
      marketCapUsd: 50_000,
      scoreBand: "LOWER_RISK",
      dailyLossLocked: false,
      cooldownUntil: "2026-10-30T23:09:00.000Z",
      now,
    });
    expect(note).toContain("under");
    expect(note).toContain("1.00 SOL");
    expect(note).toContain("2026-10-30 23:09 UTC");
  });

  it("says buys wait until the next UTC day when the daily-loss lock is on", () => {
    const note = sizeCapNote({
      limits,
      equitySol: 50, paperCashSol: 50, heldCostSol: 0,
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
          { rule: "max_pct_low_mcap", value: 3.94, threshold: 2, result: "fail" },
        ],
        "limit",
      ),
    ).toBe(
      "This buy would make this coin 3.9% of your paper money. The limit for a small coin or one with an unknown market cap is 2%, counting what you already hold. Buy less, or change the limit in Settings.",
    );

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
