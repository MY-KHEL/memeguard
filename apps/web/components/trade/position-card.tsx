"use client";

import type { PositionDto } from "@meme-guard/shared-types";
import { Button } from "@/components/ui/button";
import { fmtPct, fmtPrice, shortAddress } from "@/lib/format";
import { useLivePrice } from "@/lib/live";
import { usePortfolio } from "@/lib/paper-position";
import { liveMark, pnlClass } from "@/lib/trading/live-mark";
import { downloadPnlCard, formatHoldDuration, signedSolText } from "@/lib/trading/pnl-card";
import { realizedReturnPct } from "@/lib/trading/realized-pct";
import { leftPct, resultBreakdown } from "@/lib/trading/trade-result";
import { SellControls } from "./sell-controls";

function wash(pnl: number | null): string {
  if (pnl === null || !Number.isFinite(pnl) || pnl === 0) return "bg-muted/60";
  return pnl > 0 ? "bg-emerald-500/10 ring-1 ring-emerald-500/25" : "bg-rose-500/10 ring-1 ring-rose-500/25";
}

/** What was paid, and the market price at that moment when it was saved. */
export function EntryLine({ position }: { position: PositionDto }) {
  if (position.entryMarketPriceUsd === null) return <>Entry {fmtPrice(position.entryPriceUsd)} (market price)</>;
  return (
    <>
      You paid {fmtPrice(position.entryPriceUsd)} · market price then {fmtPrice(position.entryMarketPriceUsd)}
    </>
  );
}

/** What is left after a partial sale and the profit already taken. Nothing before the first sale. */
export function PartialLine({ position }: { position: PositionDto }) {
  const left = leftPct(position);
  if (left === null || left >= 100 || position.realizedPnlSol === null) return null;
  return (
    <p className="mt-1 font-mono text-[11px] text-muted-foreground">
      {left.toFixed(0)}% left · already taken {signedSolText(position.realizedPnlSol)}
    </p>
  );
}

export function OpenPositionCard({ position, title = "Open paper trade" }: { position: PositionDto; title?: React.ReactNode }) {
  const mark = liveMark(position, useLivePrice(position.mint));
  return (
    <div className={`rounded-lg p-3 ${wash(mark.unrealizedPnlSol)}`}>
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{title}</div>
      <p className={`mt-1 font-mono text-2xl font-semibold leading-none ${pnlClass(mark.unrealizedPnlSol)}`}>
        {mark.unrealizedPnlSol === null ? "—" : signedSolText(mark.unrealizedPnlSol)}
      </p>
      <p className={`mt-1 font-mono text-sm ${pnlClass(mark.unrealizedPct)}`}>
        {fmtPct(mark.unrealizedPct)} <span className="text-[11px] text-muted-foreground">before selling costs</span>
      </p>
      <p className="mt-2 font-mono text-[11px] text-muted-foreground">
        <EntryLine position={position} /> · now {fmtPrice(mark.priceUsd)}
      </p>
      <PartialLine position={position} />
      <SellControls position={position} />
    </div>
  );
}

export function downloadPositionPnl(position: PositionDto): void {
  if (position.realizedPnlSol === null) return;
  downloadPnlCard({
    symbol: position.symbol ?? shortAddress(position.mint),
    mintShort: shortAddress(position.mint),
    mode: position.mode,
    pnlSol: position.realizedPnlSol,
    pnlPct: realizedReturnPct(position.realizedPnlSol, position.sizeSol),
    investedSol: position.sizeSol,
    holdMs: holdMs(position),
    atIso: position.closedAt,
  });
}

function holdMs(position: PositionDto): number {
  if (!position.closedAt) return 0;
  return Math.max(0, Date.parse(position.closedAt) - Date.parse(position.openedAt));
}

/** Result of a trade that was just closed: the real fill, the same number as the portfolio. */
export function ClosedPositionCard({ position, title = "Closed paper trade" }: { position: PositionDto; title?: React.ReactNode }) {
  const { dismiss } = usePortfolio();
  const pct = realizedReturnPct(position.realizedPnlSol, position.sizeSol);
  const breakdown = resultBreakdown(position);
  return (
    <div className={`rounded-lg p-3 ${wash(position.realizedPnlSol)}`}>
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{title}</div>
      <p className={`mt-1 font-mono text-2xl font-semibold leading-none ${pnlClass(position.realizedPnlSol)}`}>
        {position.realizedPnlSol === null ? "—" : signedSolText(position.realizedPnlSol)}
      </p>
      <p className={`mt-1 font-mono text-sm ${pnlClass(pct)}`}>{fmtPct(pct)}</p>
      <p className="mt-2 font-mono text-[11px] text-muted-foreground">
        Invested {position.sizeSol.toFixed(3)} SOL · held {formatHoldDuration(holdMs(position))}
      </p>
      {breakdown ? <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{breakdown}</p> : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => downloadPositionPnl(position)}>
          Download PNL
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => dismiss(position.id)}>
          Dismiss
        </Button>
      </div>
    </div>
  );
}
