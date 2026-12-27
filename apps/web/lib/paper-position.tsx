"use client";

import { useEffect, useState } from "react";
import type { PositionDto } from "@meme-guard/shared-types";
import { api } from "@/lib/api-client";
import { useLive } from "@/lib/live";
import { useSession } from "@/components/wallet/session-provider";

const listeners = new Set<() => void>();

/** Paper buy succeeded. Open-position views refetch without waiting for the stream. */
export function notifyPaperFill(): void {
  for (const listener of listeners) listener();
}

export function useOpenPaperPosition(mint: string): PositionDto | null {
  const { me } = useSession();
  const { positionRev } = useLive();
  const [fillRev, setFillRev] = useState(0);
  const [position, setPosition] = useState<PositionDto | null>(null);
  const userId = me?.userId ?? null;
  const [shownFor, setShownFor] = useState(userId);
  if (shownFor !== userId) {
    setShownFor(userId);
    setPosition(null);
  }

  useEffect(() => {
    const listener = () => setFillRev((n) => n + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  useEffect(() => {
    if (!me) return;
    let cancel = false;
    void api
      .portfolio()
      .then((portfolio) => {
        if (cancel) return;
        setPosition(portfolio.open.find((row) => row.mint === mint && row.mode === "paper") ?? null);
      })
      .catch(() => {
        if (!cancel) setPosition(null);
      });
    return () => {
      cancel = true;
    };
  }, [me, mint, positionRev, fillRev]);

  return position;
}

export interface PaperChartMarks {
  entryPriceUsd: number | null;
  entryAt: string | null;
  exitPriceUsd: number | null;
  exitAt: string | null;
}

/** Open trade if there is one, otherwise the latest closed trade on this mint. */
export function usePaperChartMarks(mint: string): PaperChartMarks | null {
  const { me } = useSession();
  const { positionRev } = useLive();
  const [fillRev, setFillRev] = useState(0);
  const [marks, setMarks] = useState<PaperChartMarks | null>(null);
  const userId = me?.userId ?? null;
  const [shownFor, setShownFor] = useState(userId);
  if (shownFor !== userId) {
    setShownFor(userId);
    setMarks(null);
  }

  useEffect(() => {
    const listener = () => setFillRev((n) => n + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  useEffect(() => {
    if (!me) return;
    let cancel = false;
    void api
      .portfolio()
      .then((portfolio) => {
        if (cancel) return;
        const rows = [...portfolio.open, ...portfolio.closed].filter((row) => row.mint === mint && row.mode === "paper");
        const open = rows.find((row) => row.status === "open");
        const closed = rows
          .filter((row) => row.status === "closed")
          .sort((a, b) => (b.closedAt ?? b.openedAt).localeCompare(a.closedAt ?? a.openedAt))[0];
        const row = open ?? closed ?? null;
        if (!row || !(row.entryPriceUsd > 0)) {
          setMarks(null);
          return;
        }
        setMarks({
          entryPriceUsd: row.entryPriceUsd,
          entryAt: row.openedAt,
          exitPriceUsd: row.exitPriceUsd !== null && row.exitPriceUsd > 0 ? row.exitPriceUsd : null,
          exitAt: row.exitAt,
        });
      })
      .catch(() => {
        if (!cancel) setMarks(null);
      });
    return () => {
      cancel = true;
    };
  }, [me, mint, positionRev, fillRev]);

  return marks;
}
