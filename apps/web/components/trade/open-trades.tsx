"use client";

import Link from "next/link";
import type { PositionDto } from "@meme-guard/shared-types";
import { shortAddress } from "@/lib/format";
import { useWatchMintsStable } from "@/lib/live";
import { usePortfolio } from "@/lib/paper-position";
import { ClosedPositionCard, OpenPositionCard } from "./position-card";

function CoinTitle({ position, note }: { position: PositionDto; note?: string }) {
  return (
    <>
      <Link href={`/explore/${position.mint}`} className="font-medium text-foreground hover:underline">
        {position.symbol ?? shortAddress(position.mint)}
      </Link>
      {note ? ` · ${note}` : ""}
    </>
  );
}

/** Open paper trades, also for coins that have left the PASS list below. */
export function OpenTrades() {
  const { data, justClosed } = usePortfolio();
  const open = data?.open.filter((p) => p.mode === "paper") ?? [];
  useWatchMintsStable(open.map((p) => p.mint));
  if (open.length === 0 && justClosed.length === 0) return null;
  return (
    <section aria-label="Your open trades" className="flex flex-col gap-3">
      <h2 className="text-sm font-medium">Your open trades</h2>
      <div className="grid gap-3 md:grid-cols-2">
        {justClosed.map((p) => (
          <ClosedPositionCard key={p.id} position={p} title={<CoinTitle position={p} note="closed" />} />
        ))}
        {open.map((p) => (
          <OpenPositionCard key={p.id} position={p} title={<CoinTitle position={p} />} />
        ))}
      </div>
    </section>
  );
}
