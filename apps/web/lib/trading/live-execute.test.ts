import { describe, expect, it, vi } from "vitest";
import { fail, succeed, type JupiterExecuteResult } from "@meme-guard/providers";
import { acceptedLiveFill, confirmLiveSwap } from "./live-execute";

function fill(over: Partial<JupiterExecuteResult> = {}): JupiterExecuteResult {
  return {
    status: "Success",
    signature: "Sig111111111111111111111111111111111111111111111111111111111111111",
    code: 0,
    totalInputAmount: "100000000",
    totalOutputAmount: "5000000",
    ...over,
  };
}

describe("acceptedLiveFill", () => {
  it("accepts a confirmed Jupiter fill with amounts", () => {
    expect(acceptedLiveFill(fill())).toEqual({
      ok: true,
      signature: "Sig111111111111111111111111111111111111111111111111111111111111111",
      solSpent: 0.1,
      tokensOutRaw: "5000000",
    });
  });

  it("refuses a failed or incomplete landing so nothing is recorded", () => {
    expect(acceptedLiveFill(fill({ status: "Failed", error: "land failed" }))).toEqual({
      ok: false,
      error: "land failed",
    });
    expect(acceptedLiveFill(fill({ code: -1 })).ok).toBe(false);
    expect(acceptedLiveFill(fill({ signature: null })).ok).toBe(false);
    expect(acceptedLiveFill(fill({ totalOutputAmount: null })).ok).toBe(false);
  });
});

describe("confirmLiveSwap", () => {
  it("does not call Jupiter while live trading is off", async () => {
    const execute = vi.fn();
    const res = await confirmLiveSwap({
      enabled: false,
      tradable: true,
      requestId: "req-1",
      signedTransaction: "AQID",
      sizeSol: 0.05,
      execute,
    });
    expect(res).toEqual({ ok: false, status: 403, error: "live trading is off" });
    expect(execute).not.toHaveBeenCalled();
  });

  it("refuses a coin that is not tradable before landing", async () => {
    const execute = vi.fn();
    const res = await confirmLiveSwap({
      enabled: true,
      tradable: false,
      requestId: "req-1",
      signedTransaction: "AQID",
      sizeSol: 0.05,
      execute,
    });
    expect(res).toEqual({ ok: false, status: 403, error: "not tradable" });
    expect(execute).not.toHaveBeenCalled();
  });

  it("returns the confirmed fill only after Jupiter Success", async () => {
    const execute = vi.fn(async () => succeed("jupiter", fill(), false));
    const res = await confirmLiveSwap({
      enabled: true,
      tradable: true,
      requestId: "req-1",
      signedTransaction: "AQID",
      sizeSol: 0.05,
      execute,
    });
    expect(execute).toHaveBeenCalledWith({ signedTransaction: "AQID", requestId: "req-1" });
    expect(res).toEqual({
      ok: true,
      fill: {
        signature: "Sig111111111111111111111111111111111111111111111111111111111111111",
        solSpent: 0.1,
        tokensOutRaw: "5000000",
      },
    });
  });

  it("does not treat a Failed landing as a fill", async () => {
    const execute = vi.fn(async () => succeed("jupiter", fill({ status: "Failed", code: -2, error: "slippage" }), false));
    const res = await confirmLiveSwap({
      enabled: true,
      tradable: true,
      requestId: "req-1",
      signedTransaction: "AQID",
      sizeSol: 0.05,
      execute,
    });
    expect(res).toEqual({ ok: false, status: 422, error: "slippage" });
  });

  it("surfaces Jupiter outages without inventing a fill", async () => {
    const execute = vi.fn(async () => fail<JupiterExecuteResult>("jupiter", "unavailable", "down"));
    const res = await confirmLiveSwap({
      enabled: true,
      tradable: true,
      requestId: "req-1",
      signedTransaction: "AQID",
      sizeSol: 0.05,
      execute,
    });
    expect(res).toEqual({ ok: false, status: 503, error: "down" });
  });
});
