"use client";

import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import type { PositionDto } from "@meme-guard/shared-types";
import { useSession } from "@/components/wallet/session-provider";
import { api } from "@/lib/api-client";
import { useLive } from "@/lib/live";
import { createPortfolioStore } from "@/lib/portfolio-store";

/** Open positions are valued in SOL, so the SOL price behind them must not get old. */
const REFRESH_OPEN_MS = 30_000;

type Store = ReturnType<typeof createPortfolioStore>;
const PortfolioContext = createContext<Store | null>(null);

/** Loads the portfolio once for the whole page. Everything that shows a position reads it from here. */
export function PortfolioProvider({ children }: { children: ReactNode }) {
  const { me } = useSession();
  const { positionRev } = useLive();
  const [store] = useState(() => createPortfolioStore(api.portfolio));
  const userId = me?.userId ?? null;

  useEffect(() => {
    if (!userId) return;
    return () => store.reset();
  }, [store, userId]);

  useEffect(() => {
    if (userId) void store.load();
  }, [store, userId, positionRev]);

  useEffect(() => {
    if (!userId) return;
    const refresh = () => {
      if (document.visibilityState === "visible" && store.getState().data?.open.length) void store.load();
    };
    const id = setInterval(refresh, REFRESH_OPEN_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [store, userId]);

  return <PortfolioContext.Provider value={store}>{children}</PortfolioContext.Provider>;
}

export function usePortfolio() {
  const store = useContext(PortfolioContext);
  if (!store) throw new Error("usePortfolio needs PortfolioProvider");
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  return { ...state, load: store.load, apply: store.apply, dismiss: store.dismiss };
}

export function useOpenPaperPosition(mint: string): PositionDto | null {
  const { data } = usePortfolio();
  return data?.open.find((row) => row.mint === mint && row.mode === "paper") ?? null;
}

export interface PaperChartMarks {
  entryPriceUsd: number | null;
  entryAt: string | null;
  exitPriceUsd: number | null;
  exitAt: string | null;
}

/** Open trade if there is one, otherwise the latest closed trade on this mint. */
export function usePaperChartMarks(mint: string): PaperChartMarks | null {
  const { data } = usePortfolio();
  return useMemo(() => {
    if (!data) return null;
    const mine = (row: PositionDto) => row.mint === mint && row.mode === "paper";
    const latestClosed = data.closed
      .filter(mine)
      .sort((a, b) => (b.closedAt ?? b.openedAt).localeCompare(a.closedAt ?? a.openedAt))[0];
    const row = data.open.find(mine) ?? latestClosed;
    if (!row || !(row.entryPriceUsd > 0)) return null;
    return {
      entryPriceUsd: row.entryPriceUsd,
      entryAt: row.openedAt,
      exitPriceUsd: row.exitPriceUsd,
      exitAt: row.exitAt,
    };
  }, [data, mint]);
}
