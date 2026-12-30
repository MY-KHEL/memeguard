"use client";

import { useEffect, useState } from "react";
import type { PositionDto, QuotePreview } from "@meme-guard/shared-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api-client";
import { fmtPct } from "@/lib/format";
import { usePortfolio } from "@/lib/paper-position";
import { tradeFailureText } from "@/lib/trading/trade-result";

const CHOICES = [10, 25, 50, 90, 100];
const PREVIEW_MS = 8_000;

/** Sell part or all of a paper position. Pick a percent, see what it pays, then confirm. */
export function SellControls({ position }: { position: PositionDto }) {
  const { apply } = usePortfolio();
  const [pct, setPct] = useState<number | null>(null);
  const [custom, setCustom] = useState("");
  const [preview, setPreview] = useState<{ pct: number; quote: QuotePreview } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { id, mint } = position;

  useEffect(() => {
    if (pct === null || busy) return;
    let cancelled = false;
    const ask = () =>
      void api
        .tradePreview({ mint, side: "sell", positionId: id, sellPct: pct })
        .then((quote) => {
          if (!cancelled) setPreview({ pct, quote });
        })
        .catch(() => undefined);
    // Wait for typing to stop before asking for a price.
    const first = setTimeout(ask, 250);
    const repeat = setInterval(ask, PREVIEW_MS);
    return () => {
      cancelled = true;
      clearTimeout(first);
      clearInterval(repeat);
    };
  }, [id, mint, pct, busy]);

  function choose(next: number | null, typed = "") {
    setPct(next);
    setCustom(typed);
    setError(null);
  }

  async function sell() {
    if (pct === null) return;
    setBusy(true);
    setError(null);
    try {
      const fill = await api.paperSell({ positionId: id, sellPct: pct });
      apply(fill);
      choose(null);
    } catch (err) {
      setError(err instanceof ApiError ? (tradeFailureText(err.message, "sell") ?? err.message) : "The sale did not go through. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const quote = preview && preview.pct === pct ? preview.quote : null;
  const cost = pct === null ? 0 : position.remainingCostSol * (pct / 100);
  const receive = quote?.expectedOut ?? null;

  return (
    <div className="mt-3">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="How much to sell">
        {CHOICES.map((choice) => (
          <Button
            key={choice}
            type="button"
            size="sm"
            variant={pct === choice && !custom ? "default" : "outline"}
            aria-pressed={pct === choice && !custom}
            disabled={busy}
            onClick={() => choose(choice)}
          >
            {choice === 100 ? "All" : `${choice}%`}
          </Button>
        ))}
        <Input
          type="number"
          min={1}
          max={100}
          step={1}
          inputMode="numeric"
          placeholder="Other %"
          aria-label="Other percent to sell"
          value={custom}
          disabled={busy}
          onChange={(e) => {
            const value = Number(e.target.value);
            choose(Number.isInteger(value) && value >= 1 && value <= 100 ? value : null, e.target.value);
          }}
          className="h-8 w-24"
        />
      </div>
      {pct !== null ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" disabled={busy} onClick={() => void sell()}>
            {busy ? "Selling…" : pct === 100 ? "Sell all" : `Sell ${pct}%`}
          </Button>
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => choose(null)}>
            Cancel
          </Button>
          <p className="font-mono text-[11px] text-muted-foreground" aria-live="polite">
            {receive !== null
              ? `You would get about ${receive.toFixed(4)} SOL${cost > 0 ? ` (${fmtPct(((receive - cost) / cost) * 100)}), after selling costs` : ""}`
              : quote
                ? "No sale price right now"
                : "Checking the price…"}
          </p>
        </div>
      ) : null}
      {error ? <p className="mt-2 text-xs text-destructive" role="alert">{error}</p> : null}
    </div>
  );
}
