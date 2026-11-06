import { describe, expect, it } from "vitest";
import { formatHoldDuration, pnlCardFilename, signedPctText, signedSolText } from "./pnl-card";

describe("signedSolText", () => {
  it("signs profits and keeps losses negative", () => {
    expect(signedSolText(0.012)).toBe("+0.012 SOL");
    expect(signedSolText(-0.004)).toBe("-0.004 SOL");
    expect(signedSolText(0)).toBe("0.000 SOL");
  });
});

describe("signedPctText", () => {
  it("formats percent with a sign and dashes unknowns", () => {
    expect(signedPctText(12.5)).toBe("+12.5%");
    expect(signedPctText(-3)).toBe("-3.0%");
    expect(signedPctText(null)).toBe("—");
  });
});

describe("formatHoldDuration", () => {
  it("formats Trojan-style hold times", () => {
    expect(formatHoldDuration(46_000)).toBe("46s");
    expect(formatHoldDuration(106_000)).toBe("1m 46s");
    expect(formatHoldDuration(85_000)).toBe("1m 25s");
    expect(formatHoldDuration(3_600_000 + 180_000)).toBe("1h 3m");
    expect(formatHoldDuration(86_400_000 + 3_600_000 * 4)).toBe("1d 4h");
    expect(formatHoldDuration(-1)).toBe("—");
  });
});

describe("pnlCardFilename", () => {
  it("tags win and loss filenames for Meme Guard", () => {
    expect(pnlCardFilename("PILLSEY", 0.1)).toBe("memeguard-PILLSEY-win.png");
    expect(pnlCardFilename("PILLSEY", -0.1)).toBe("memeguard-PILLSEY-loss.png");
    expect(pnlCardFilename("weird coin!!", 1)).toBe("memeguard-weirdcoin-win.png");
  });
});
