"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { applyLiveCandle, applyTickToCandles, TIMEFRAME_SECONDS } from "@meme-guard/providers/candles";
import { CANDLE_TIMEFRAMES, type CandleTimeframe, type CandlesResponse } from "@meme-guard/shared-types";
import { api, ApiError } from "@/lib/api-client";
import { fmtPrice } from "@/lib/format";
import { useLive, useWatchMintsStable } from "@/lib/live";
import { activeCandle } from "@/lib/live-price";
import { usePaperChartMarks } from "@/lib/paper-position";
import { ProviderNotice } from "./provider-notice";

const CandleChart = dynamic(() => import("./candle-chart"), {
  ssr: false,
  loading: () => <div className="h-[480px] animate-pulse rounded bg-black/5 dark:bg-white/5" />,
});

/** Full history. The last candle moves with the live price in between. */
const REFRESH_MS = 60_000;

type State = { kind: "loading" } | { kind: "ready"; tf: CandleTimeframe; res: CandlesResponse } | { kind: "error"; message: string };

type LiveValues = ReturnType<typeof useLive>;

function paintLive(
  res: CandlesResponse,
  tf: CandleTimeframe,
  bar: LiveValues["candles"][string] | undefined,
  live: LiveValues["ticks"][string] | undefined,
): CandlesResponse {
  if (!res.ok) return res;
  const active = activeCandle(bar?.timeframe === tf ? bar : null, live);
  if (res.source === "birdeye" && active) {
    const data = applyLiveCandle(res.data, {
      time: active.time,
      open: active.open,
      high: active.high,
      low: active.low,
      close: active.close,
      volume: active.volume,
    });
    return data === res.data ? res : { ...res, data };
  }
  const price = live?.priceUsd;
  if (!live || price == null) return res;
  const nowSec = Math.floor(Date.parse(live.ts) / 1000);
  const data = applyTickToCandles(res.data, price, nowSec, TIMEFRAME_SECONDS[tf]);
  return data === res.data ? res : { ...res, data };
}

export function CandlesPanel({ mint }: { mint: string }) {
  const [tf, setTf] = useState<CandleTimeframe>("1m");
  const [state, setState] = useState<State>({ kind: "loading" });
  const [tick, setTick] = useState(0);
  const { ticks, candles, watchChart, setBirdeyeChart } = useLive();
  const marks = usePaperChartMarks(mint);
  const entry = marks?.entryPriceUsd ? { priceUsd: marks.entryPriceUsd, at: marks.entryAt } : null;
  const exit = marks?.exitPriceUsd ? { priceUsd: marks.exitPriceUsd, at: marks.exitAt } : null;
  useWatchMintsStable([mint]);
  const live = ticks[mint];
  const bar = candles[mint];
  // Latest values for the candle request below, which finishes later. Must stay above that effect.
  const liveRef = useRef(live);
  const barRef = useRef(bar);
  useEffect(() => {
    liveRef.current = live;
    barRef.current = bar;
  }, [live, bar]);

  useEffect(() => {
    watchChart({ mint, tf });
    return () => watchChart(null);
  }, [mint, tf, watchChart]);

  useEffect(() => {
    const controller = new AbortController();
    api
      .candles(mint, tf, { signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) setState({ kind: "ready", tf, res: paintLive(res, tf, barRef.current, liveRef.current) });
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setState({ kind: "error", message: err instanceof ApiError ? err.message : "Could not load candles" });
      });
    return () => controller.abort();
  }, [mint, tf, tick]);

  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === "visible") setTick((n) => n + 1);
    }, REFRESH_MS);
    return () => clearInterval(id);
  }, []);

  const historyReady = state.kind === "ready" && state.res.ok;
  const historySource = historyReady && state.kind === "ready" && state.res.ok ? state.res.source : null;
  useEffect(() => {
    setBirdeyeChart(historySource === "birdeye" ? mint : null);
    return () => setBirdeyeChart(null);
  }, [historySource, mint, setBirdeyeChart]);

  // Add each new live bar or price to the loaded candles, once per update.
  const [painted, setPainted] = useState({ bar, live });
  if (painted.bar !== bar || painted.live !== live) {
    setPainted({ bar, live });
    if (state.kind === "ready") {
      const res = paintLive(state.res, state.tf, bar, live);
      if (res !== state.res) setState({ ...state, res });
    }
  }

  return (
    <section className="rounded-2xl bg-card p-4 shadow-[0_1px_1px_rgb(15_23_42/0.04),0_18px_40px_-28px_rgb(30_64_175/0.35)] ring-1 ring-slate-200/90 dark:shadow-none dark:ring-stone-800">
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-sm font-medium">Price</h2>
        <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Timeframe">
          {CANDLE_TIMEFRAMES.map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={t === tf}
              type="button"
              onClick={() => setTf(t)}
              className={`min-h-8 rounded-lg px-2 py-1 font-mono text-xs ${t === tf ? "bg-muted text-foreground" : "text-muted-foreground hover:bg-muted/60"}`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {state.kind === "loading" ? (
        <div className="h-[480px] animate-pulse rounded bg-black/5 dark:bg-white/5" />
      ) : state.kind === "error" ? (
        <ProviderNotice title="Chart unavailable" detail={state.message} onRetry={() => setTick((n) => n + 1)} />
      ) : !state.res.ok ? (
        <ProviderNotice
          title="Chart unavailable"
          detail={describeReason(state.res.reason, state.res.source, state.res.error)}
          onRetry={() => setTick((n) => n + 1)}
        />
      ) : state.res.data.length === 0 ? (
        <ProviderNotice title="No candles yet" detail={`${state.res.source} has no ${tf} history for this pair yet. Try a smaller timeframe or check back shortly.`} />
      ) : (
        <>
          <CandleChart candles={state.res.data} view={`${mint}:${state.tf}`} secondsVisible={state.tf === "1m"} entry={entry} exit={exit} />
          <p className="mt-2 text-right font-mono text-[11px] text-muted-foreground">
            {entry ? `You paid ${fmtPrice(entry.priceUsd)} · ` : ""}
            {exit ? `Sold at ${fmtPrice(exit.priceUsd)} · ` : ""}
            {state.res.data.length} candles · {state.res.source}
            {state.res.fromCache ? " · cached" : ""} · {new Date(state.res.fetchedAt).toLocaleTimeString()}
          </p>
        </>
      )}
    </section>
  );
}

export function describeReason(reason: string, source: string, error?: string): string {
  switch (reason) {
    case "not_configured":
      return `${source} is not configured on this server (API key missing). Data from this source is treated as unverified.`;
    case "rate_limited":
      return `${source} rate limit reached. Retrying automatically.`;
    case "timeout":
      return `${source} timed out.`;
    case "not_found":
      return `${source} has no record of this token or pair.`;
    case "invalid_response":
      return `${source} returned an unexpected response${error ? `: ${error}` : ""}.`;
    default:
      return `${source} is unavailable${error ? `: ${error}` : ""}.`;
  }
}
