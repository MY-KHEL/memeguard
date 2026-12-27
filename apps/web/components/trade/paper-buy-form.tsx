"use client";

import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { VersionedTransaction } from "@solana/web3.js";
import { tradingConfig } from "@meme-guard/trading";
import type { QuotePreview, ScoreBand } from "@meme-guard/shared-types";
import { api, ApiError } from "@/lib/api-client";
import { useSession } from "@/components/wallet/session-provider";
import { fmtPct, fmtPrice, shortAddress } from "@/lib/format";
import { useLive } from "@/lib/live";
import { notifyPaperFill, useOpenPaperPosition } from "@/lib/paper-position";
import { liveMark, pnlClass } from "@/lib/trading/live-mark";
import { downloadPnlCard, formatHoldDuration, signedSolText } from "@/lib/trading/pnl-card";
import { limitRefusal, paperSizeAllowance, sizeCapNote } from "@/lib/trading/size-note";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { LiveModeNote, ModeButtons, TradeModeContext } from "./trade-mode";

const defaultLadder = tradingConfig.exit_plan.default_ladder.map((s) => ({ multiple: s.multiple, sellPct: s.sell_pct }));

function solFromLamports(lamports: string | null): string {
  if (!lamports) return "—";
  const value = Number(lamports) / 1_000_000_000;
  return Number.isFinite(value) ? value.toFixed(4) : "—";
}

function baseUnits(raw: string | null): string {
  if (!raw || !/^\d+$/.test(raw)) return raw ?? "—";
  return raw.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function holdUntilNow(openedAt: string): { holdMs: number; atIso: string } {
  const now = Date.now();
  const openedMs = new Date(openedAt).getTime();
  return { holdMs: Number.isFinite(openedMs) ? Math.max(0, now - openedMs) : 0, atIso: new Date(now).toISOString() };
}

export function PaperBuyForm({
  mint,
  symbol,
  priceChange1hPct,
  marketCapUsd = null,
  scoreBand = null,
  disabledReason,
}: {
  mint: string;
  symbol?: string | null;
  priceChange1hPct?: number | null;
  marketCapUsd?: number | null;
  scoreBand?: ScoreBand | null;
  disabledReason?: string | null;
}) {
  const { me, refresh } = useSession();
  const { signTransaction } = useWallet();
  const tradeMode = useContext(TradeModeContext);
  const [localMode, setLocalMode] = useState<"paper" | "live">("paper");
  const mode = tradeMode?.mode ?? localMode;
  const setMode = tradeMode?.setMode ?? setLocalMode;
  const liveEnabled =
    (tradeMode?.liveEnabled ?? me?.liveTrading ?? false) && (me?.liveAllowlisted ?? false) && !(me?.liveKillSwitch ?? false);
  const position = useOpenPaperPosition(mint);
  const { ticks } = useLive();
  const mark = position ? liveMark(position, ticks[mint]?.priceUsd ?? null) : null;
  /** What the user typed. Null until then, so the form suggests the largest allowed size. */
  const [typedSize, setTypedSize] = useState<string | null>(null);
  const [thesis, setThesis] = useState("");
  const [sellReason, setSellReason] = useState("");
  const [stopPct, setStopPct] = useState(String(tradingConfig.exit_plan.default_stop_pct));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [preview, setPreview] = useState<QuotePreview | null>(null);
  const [fomoAsk, setFomoAsk] = useState(false);
  const [fomoConfirmed, setFomoConfirmed] = useState(false);
  const [liveQuote, setLiveQuote] = useState<Awaited<ReturnType<typeof api.liveOrder>> | null>(null);
  const [closedPnl, setClosedPnl] = useState<{
    pnlSol: number;
    pnlPct: number | null;
    investedSol: number;
    holdMs: number;
    atIso: string;
  } | null>(null);

  const allowance = useMemo(
    () =>
      me
        ? paperSizeAllowance({
            limits: me.limits,
            paperCashSol: me.paperBalanceSol,
            marketCapUsd,
            scoreBand,
          })
        : null,
    [me, marketCapUsd, scoreBand],
  );
  const capNote = me
    ? sizeCapNote({
        limits: me.limits,
        paperCashSol: me.paperBalanceSol,
        marketCapUsd,
        scoreBand,
        dailyLossLocked: me.dailyLossLocked,
        cooldownUntil: me.cooldownUntil,
      })
    : null;

  const suggestedSize = allowance && allowance.maxSol > 0 ? allowance.maxSol.toFixed(2) : "";
  const sizeSol = typedSize ?? suggestedSize;

  const thesisOk = thesis.trim().length >= tradingConfig.discipline.min_thesis_chars;
  const sellOk = sellReason.trim().length >= tradingConfig.discipline.min_sell_reason_chars;
  const size = Number(sizeSol);
  const liveCap = tradingConfig.execution.max_order_sol;
  const sizeRef = useRef(size);
  useEffect(() => {
    sizeRef.current = size;
  }, [size]);
  const ready = thesisOk && sellOk && size > 0 && !disabledReason;
  const liveReady = thesisOk && sellOk && size > 0 && size <= liveCap && !disabledReason;
  const gateHint = disabledReason
    ? disabledReason
    : !thesisOk
      ? `Why you are buying needs at least ${tradingConfig.discipline.min_thesis_chars} characters.`
      : !sellOk
        ? `What would make you sell needs at least ${tradingConfig.discipline.min_sell_reason_chars} characters.`
        : !(size > 0)
          ? "Enter a SOL size above zero."
          : null;

  // A live quote is only valid for the coin and size it was built for.
  const quoteFor = `${mint}:${size}`;
  const [shownQuoteFor, setShownQuoteFor] = useState(quoteFor);
  if (shownQuoteFor !== quoteFor) {
    setShownQuoteFor(quoteFor);
    setLiveQuote(null);
  }

  const [closedPnlMint, setClosedPnlMint] = useState(mint);
  if (closedPnlMint !== mint) {
    setClosedPnlMint(mint);
    setClosedPnl(null);
  }

  useEffect(() => {
    if (!me || !ready) return;
    const id = setInterval(() => {
      void api
        .tradePreview({ mint, side: "buy", sizeSol: size, fomoConfirmed })
        .then(setPreview)
        .catch(() => undefined);
    }, 8000);
    void api.tradePreview({ mint, side: "buy", sizeSol: size, fomoConfirmed }).then(setPreview).catch(() => undefined);
    return () => clearInterval(id);
  }, [me, mint, size, ready, fomoConfirmed]);

  const fomo = useMemo(() => {
    const ch = priceChange1hPct ?? preview?.fomo;
    return typeof ch === "number" ? ch >= tradingConfig.discipline.fomo_1h_change_pct : Boolean(preview?.fomo);
  }, [priceChange1hPct, preview]);

  async function submit(confirmed = fomoConfirmed) {
    if (!me) return;
    if (fomo && !confirmed) {
      setFomoAsk(true);
      return;
    }
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await api.paperBuy({
        mint,
        sizeSol: size,
        thesis: thesis.trim(),
        sellReason: sellReason.trim(),
        stopPct: Number(stopPct) || tradingConfig.exit_plan.default_stop_pct,
        ladder: defaultLadder,
        fomoConfirmed: confirmed,
      });
      setClosedPnl(null);
      setOk("Paper buy filled at the live quote. Risk-reduced, not safe.");
      notifyPaperFill();
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? limitRefusal(err.detail, err.message) : "Buy failed");
    } finally {
      setBusy(false);
    }
  }

  async function buildLive() {
    if (!me || !liveEnabled) return;
    setBusy(true);
    setError(null);
    setOk(null);
    setLiveQuote(null);
    try {
      const requested = size;
      const order = await api.liveOrder({ mint, sizeSol: requested });
      if (sizeRef.current !== requested) return;
      setLiveQuote(order);
    } catch (err) {
      setError(err instanceof ApiError ? limitRefusal(err.detail, err.message) : "Live order failed");
    } finally {
      setBusy(false);
    }
  }

  function bytesToBase64(bytes: Uint8Array): string {
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  async function closePaper() {
    if (!position || !mark || mark.unrealizedPnlSol === null) return;
    const snapshot = {
      pnlSol: mark.unrealizedPnlSol,
      pnlPct: mark.unrealizedPct,
      investedSol: position.remainingCostSol > 0 ? position.remainingCostSol : position.sizeSol,
      ...holdUntilNow(position.openedAt),
    };
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await api.paperSell({ positionId: position.id, close: true });
      setClosedPnl(snapshot);
      setOk("Paper position closed.");
      notifyPaperFill();
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? limitRefusal(err.detail, err.message) : "Close failed");
    } finally {
      setBusy(false);
    }
  }

  function downloadClosedPnl() {
    if (!closedPnl) return;
    downloadPnlCard({
      symbol: symbol ?? shortAddress(mint),
      mintShort: shortAddress(mint),
      mode: "paper",
      pnlSol: closedPnl.pnlSol,
      pnlPct: closedPnl.pnlPct,
      investedSol: closedPnl.investedSol,
      holdMs: closedPnl.holdMs,
      atIso: closedPnl.atIso,
    });
  }

  async function signLive() {
    if (!me || !liveQuote || !liveReady) return;
    if (!signTransaction) {
      setError("This wallet cannot sign a transaction.");
      return;
    }
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const bytes = Uint8Array.from(atob(liveQuote.transaction), (char) => char.charCodeAt(0));
      const signed = await signTransaction(VersionedTransaction.deserialize(bytes));
      const result = await api.liveExecute({
        mint,
        sizeSol: size,
        thesis,
        sellReason,
        stopPct: Number(stopPct),
        ladder: defaultLadder,
        fomoConfirmed,
        requestId: liveQuote.requestId,
        signedTransaction: bytesToBase64(signed.serialize()),
      });
      setLiveQuote(null);
      setOk(`Live buy confirmed · ${result.signature.slice(0, 8)}…`);
      notifyPaperFill();
      await refresh();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Wallet rejected the swap";
      setError(
        err instanceof ApiError
          ? limitRefusal(err.detail, err.message)
          : message.toLowerCase().includes("reject") || message.toLowerCase().includes("cancel")
            ? "Rejected in the wallet."
            : message,
      );
    } finally {
      setBusy(false);
    }
  }

  const pnlWash =
    mark?.unrealizedPnlSol == null || !Number.isFinite(mark.unrealizedPnlSol) || mark.unrealizedPnlSol === 0
      ? "bg-muted/60"
      : mark.unrealizedPnlSol > 0
        ? "bg-emerald-500/10 ring-1 ring-emerald-500/25"
        : "bg-rose-500/10 ring-1 ring-rose-500/25";

  const openTrade =
    mode === "paper" && position && mark ? (
      <div className={`rounded-lg p-3 ${pnlWash}`}>
        <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Open paper trade</p>
        <p className={`mt-1 font-mono text-2xl font-semibold leading-none ${pnlClass(mark.unrealizedPnlSol)}`}>
          {mark.unrealizedPnlSol === null ? "—" : signedSolText(mark.unrealizedPnlSol)}
        </p>
        <p className={`mt-1 font-mono text-sm ${pnlClass(mark.unrealizedPct)}`}>{fmtPct(mark.unrealizedPct)}</p>
        <p className="mt-2 font-mono text-[11px] text-muted-foreground">Entry {fmtPrice(position.entryPriceUsd)}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy || mark.unrealizedPnlSol === null}
            onClick={() => void closePaper()}
          >
            {busy ? "Closing…" : "Close paper"}
          </Button>
        </div>
      </div>
    ) : null;

  const closedTrade =
    mode === "paper" && closedPnl ? (
      <div
        className={`rounded-lg p-3 ${
          closedPnl.pnlSol > 0
            ? "bg-emerald-500/10 ring-1 ring-emerald-500/25"
            : closedPnl.pnlSol < 0
              ? "bg-rose-500/10 ring-1 ring-rose-500/25"
              : "bg-muted/60"
        }`}
      >
        <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Closed paper trade</p>
        <p className={`mt-1 font-mono text-2xl font-semibold leading-none ${pnlClass(closedPnl.pnlSol)}`}>
          {signedSolText(closedPnl.pnlSol)}
        </p>
        <p className={`mt-1 font-mono text-sm ${pnlClass(closedPnl.pnlPct)}`}>{fmtPct(closedPnl.pnlPct)}</p>
        <p className="mt-2 font-mono text-[11px] text-muted-foreground">
          Invested {closedPnl.investedSol.toFixed(3)} SOL · held {formatHoldDuration(closedPnl.holdMs)}
        </p>
        <Button type="button" size="sm" variant="outline" className="mt-3" onClick={downloadClosedPnl}>
          Download PNL
        </Button>
      </div>
    ) : null;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (mode === "live") void buildLive();
        else void submit();
      }}
    >
      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <CardTitle>{mode === "live" ? "Live" : "Paper"} buy {symbol ?? ""}</CardTitle>
          <span className="font-mono text-[11px] text-muted-foreground">{me ? `${me.paperBalanceSol.toFixed(3)} SOL virtual` : "Not signed in"}</span>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
      {tradeMode ? null : <ModeButtons mode={mode} onChange={setMode} />}
      {openTrade}
      {closedTrade}
      {mode === "live" && !tradeMode ? <LiveModeNote enabled={liveEnabled} /> : null}
      {!me ? (
        <p className="text-sm text-muted-foreground">Connect a wallet and sign in to trade. Meme Guard never asks for a seed phrase.</p>
      ) : mode === "live" ? (
        <>
          <label className="text-xs text-muted-foreground">
            Size (SOL)
            <Input type="number" min={0.01} step="0.01" value={sizeSol} onChange={(e) => setTypedSize(e.target.value)} className="mt-1" />
          </label>
          {capNote ? <p className="text-[11px] leading-relaxed text-muted-foreground">{capNote}</p> : null}
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            The note above is the paper cap. A live order on this server is capped at {liveCap} SOL.
          </p>
          <label className="text-xs text-muted-foreground">
            Why I am buying
            <Textarea value={thesis} onChange={(e) => setThesis(e.target.value)} rows={2} className="mt-1" />
          </label>
          <label className="text-xs text-muted-foreground">
            What would make me sell
            <Textarea value={sellReason} onChange={(e) => setSellReason(e.target.value)} rows={2} className="mt-1" />
          </label>
          <label className="text-xs text-muted-foreground">
            Stop-loss %
            <Input type="number" min={1} max={90} value={stopPct} onChange={(e) => setStopPct(e.target.value)} className="mt-1 w-28" />
          </label>
          {liveQuote ? (
            <div className="rounded-md border border-border p-3 text-xs leading-relaxed">
              <p>Pay {solFromLamports(liveQuote.inAmountLamports)} SOL. Expected output {baseUnits(liveQuote.outAmountLamports)} base units.</p>
              <p>Price impact {fmtPct(liveQuote.priceImpactPct)}. Slippage {liveQuote.slippageBps / 100}%.</p>
              <p>No platform fee from Meme Guard. Jupiter may take a platform fee on the route. Your wallet shows the network fee.</p>
              <p className="mt-1 text-muted-foreground">
                Sign in your wallet, then Meme Guard lands the swap through Jupiter and records it only after confirmation.
              </p>
              <Button type="button" size="sm" className="mt-2" disabled={busy || !liveReady} onClick={() => void signLive()}>
                {busy ? "Confirming…" : "Sign and send"}
              </Button>
            </div>
          ) : null}
          {error ? <p className="text-xs text-destructive">{error}</p> : null}
          {ok ? <p className="text-xs text-emerald-700 dark:text-emerald-400">{ok}</p> : null}
          {gateHint ? <p className="text-xs text-muted-foreground">{gateHint}</p> : null}
          <Button type="submit" disabled={!liveEnabled || !liveReady || busy}>
            {busy ? "Building…" : liveEnabled ? "Build live swap" : "Live trading is off"}
          </Button>
        </>
      ) : disabledReason ? (
        <p className="text-sm text-muted-foreground">{disabledReason}</p>
      ) : (
        <>
      <label className="text-xs text-muted-foreground">
        Size (SOL)
        <Input
          type="number"
          min={0.01}
          step="0.01"
          value={sizeSol}
          onChange={(e) => setTypedSize(e.target.value)}
          className="mt-1"
        />
      </label>
      {capNote ? <p className="text-[11px] leading-relaxed text-muted-foreground">{capNote}</p> : null}
      <label className="text-xs text-muted-foreground">
        Why I am buying
        <Textarea value={thesis} onChange={(e) => setThesis(e.target.value)} rows={2} className="mt-1" />
      </label>
      <label className="text-xs text-muted-foreground">
        What would make me sell
        <Textarea value={sellReason} onChange={(e) => setSellReason(e.target.value)} rows={2} className="mt-1" />
      </label>
      <label className="text-xs text-muted-foreground">
        Stop-loss %
        <Input type="number" min={1} max={90} value={stopPct} onChange={(e) => setStopPct(e.target.value)} className="mt-1 w-28" />
      </label>
      <p className="text-[11px] text-muted-foreground">
        Default scale-out: 30% at 2x, 30% at 3x, 40% at 5x. Stops on thin liquidity can slip or fail. Passing filters is risk-reduced, not safe.
      </p>
      {preview?.fillPriceSol ? (
        <p className="font-mono text-[11px] text-muted-foreground">
          Quote {fmtPrice(preview.fillPriceSol)} SOL/token · impact {fmtPct(preview.priceImpactPct)} · out {preview.expectedOut?.toPrecision(6)}
        </p>
      ) : null}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
      {ok ? <p className="text-xs text-emerald-700 dark:text-emerald-400">{ok}</p> : null}
      {gateHint ? <p className="text-xs text-muted-foreground">{gateHint}</p> : null}
      <Button type="submit" disabled={!ready || busy}>
        {busy ? "Filling…" : "Paper buy"}
      </Button>

      {fomoAsk ? (
        <div className="rounded-md border border-amber-300/60 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-400/30 dark:bg-amber-950/40 dark:text-amber-100">
          <p>This coin is already up a large percentage in the last hour. Would you still buy at this price with no chart in front of you?</p>
          <div className="mt-2 flex gap-2">
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setFomoConfirmed(true);
                setFomoAsk(false);
                void submit(true);
              }}
            >
              Yes, still buy
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setFomoAsk(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}
        </>
      )}
        </CardContent>
      </Card>
    </form>
  );
}
