import { describe, expect, it } from "vitest";
import { acceptedLiveSellFill } from "./live-sell";

describe("acceptedLiveSellFill", () => {
  it("maps output lamports to SOL received", () => {
    const ok = acceptedLiveSellFill({
      status: "Success",
      code: 0,
      signature: "sig",
      totalInputAmount: "1000000",
      totalOutputAmount: "50000000",
    });
    expect(ok).toEqual({
      ok: true,
      signature: "sig",
      solReceived: 0.05,
      tokensInRaw: "1000000",
    });
  });

  it("refuses failed or incomplete fills", () => {
    expect(acceptedLiveSellFill({ status: "Failed", code: 1, signature: null, totalInputAmount: null, totalOutputAmount: null }).ok).toBe(
      false,
    );
    expect(
      acceptedLiveSellFill({
        status: "Success",
        code: 0,
        signature: "sig",
        totalInputAmount: "1",
        totalOutputAmount: "0",
      }).ok,
    ).toBe(false);
  });
});
