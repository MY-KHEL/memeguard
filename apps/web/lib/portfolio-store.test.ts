import { describe, expect, it } from "vitest";
import type { PortfolioResponse, PositionDto } from "@meme-guard/shared-types";
import { createPortfolioStore } from "./portfolio-store";

const position = (id: string, status: "open" | "closed" = "open") => ({ id, mint: `mint-${id}`, status }) as PositionDto;
const portfolio = (open: PositionDto[], closed: PositionDto[] = []) => ({ paperBalanceSol: 50, open, closed }) as unknown as PortfolioResponse;

/** A fetcher whose replies the test releases one by one. */
function manual() {
  const waiting: Array<{ resolve: (p: PortfolioResponse) => void; reject: (e: Error) => void }> = [];
  const fetcher = () => new Promise<PortfolioResponse>((resolve, reject) => waiting.push({ resolve, reject }));
  const settle = async () => {
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
  };
  return { fetcher, waiting, settle };
}

describe("portfolio store", () => {
  it("joins requests made during a load into one more load", async () => {
    const { fetcher, waiting, settle } = manual();
    const store = createPortfolioStore(fetcher);
    void store.load();
    void store.load();
    void store.load();
    expect(waiting).toHaveLength(1);
    waiting[0]!.resolve(portfolio([]));
    await settle();
    expect(waiting).toHaveLength(2);
    waiting[1]!.resolve(portfolio([position("a")]));
    await settle();
    expect(waiting).toHaveLength(2);
    expect(store.getState().data?.open).toHaveLength(1);
  });

  it("does not let an older reply bring back a closed trade", async () => {
    const { fetcher, waiting, settle } = manual();
    const store = createPortfolioStore(fetcher);
    void store.load();
    waiting[0]!.resolve(portfolio([position("a")]));
    await settle();

    void store.load();
    store.apply({ position: position("a", "closed"), paperBalanceSol: 51, closed: true });
    expect(store.getState().data?.open).toHaveLength(0);
    waiting[1]!.resolve(portfolio([position("a")]));
    await settle();
    expect(store.getState().data?.open).toHaveLength(0);
    expect(store.getState().data?.paperBalanceSol).toBe(51);
    // The dropped reply is asked for again.
    expect(waiting).toHaveLength(3);
  });

  it("shows a new buy at once and keeps the last closed trade until dismissed", async () => {
    const { fetcher, waiting, settle } = manual();
    const store = createPortfolioStore(fetcher);
    void store.load();
    waiting[0]!.resolve(portfolio([]));
    await settle();
    store.apply({ position: position("a"), paperBalanceSol: 49, closed: false });
    expect(store.getState().data?.open.map((p) => p.id)).toEqual(["a"]);
    store.apply({ position: position("a", "closed"), paperBalanceSol: 50, closed: true });
    expect(store.getState().justClosed.map((p) => p.id)).toEqual(["a"]);
    store.dismiss("a");
    expect(store.getState().justClosed).toHaveLength(0);
  });

  it("keeps positions on screen when a load fails", async () => {
    const { fetcher, waiting, settle } = manual();
    const store = createPortfolioStore(fetcher);
    void store.load();
    waiting[0]!.resolve(portfolio([position("a")]));
    await settle();
    void store.load();
    waiting[1]!.reject(new Error("offline"));
    await settle();
    expect(store.getState().data?.open).toHaveLength(1);
    expect(store.getState().error).toBe("offline");
  });

  it("drops a reply that belongs to the previous user", async () => {
    const { fetcher, waiting, settle } = manual();
    const store = createPortfolioStore(fetcher);
    void store.load();
    store.reset();
    waiting[0]!.resolve(portfolio([position("a")]));
    await settle();
    expect(store.getState().data).toBeNull();
  });
});
