import { describe, expect, it } from "vitest";
import { riskConfig } from "./config";

describe("calibration lookback", () => {
  it("keeps reports long enough for a week of 24h outcomes", () => {
    const dayHours = 24;
    expect(riskConfig.calibration.lookback_hours).toBeGreaterThanOrEqual(dayHours * 8);
    expect(riskConfig.calibration.offsets_minutes).toContain(1440);
  });
});
