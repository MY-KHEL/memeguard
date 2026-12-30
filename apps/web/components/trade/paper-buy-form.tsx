"use client";

import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { VersionedTransaction } from "@solana/web3.js";
import { tradingConfig } from "@meme-guard/trading";
import type { QuotePreview, ScoreBand } from "@meme-guard/shared-types";
import { api, ApiError } from "@/lib/api-client";
import { useSession } from "@/components/wallet/session-provider";
import { fmtPct, fmtPrice } from "@/lib/format";
import { useOpenPaperPosition, usePortfolio } from "@/lib/paper-position";
import { limitRefusal, paperSizeAllowance, sizeCapNote } from "@/lib/trading/size-note";
import { tradeFailureText } from "@/lib/trading/trade-result";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ClosedPositionCard, OpenPositionCard } from "./position-card";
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
  const { data, justClosed, apply, load } = usePortfolio();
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
  const equitySol = data?.equitySol ?? me?.paperBalanceSol ?? 0;
  const paperCashSol = data?.paperBalanceSol ?? me?.paperBalanceSol ?? 0;
  const sizeInput = me ? { limits: me.limits, equitySol, paperCashSol, heldCostSol: position?.remainingCostSol ?? 0, marketCapUsd, scoreBand } : null;
  const allowance = sizeInput ? paperSizeAllowance(sizeInput) : null;
  const capNote =
    me && sizeInput ? sizeCapNote({ ...sizeInput, dailyLossLocked: me.dailyLossLocked, cooldownUntil: me.cooldownUntil }) : null;
  /** The coin is at its limit. Live orders have their own limit. */
  const full = mode === "paper" && allowance !== null && allowance.suggestedSol <= 0;

  const suggestedSize = allowance && allowance.suggestedSol > 0 ? allowance.suggestedSol.toFixed(2) : "";
  const sizeSol = typedSize ?? suggestedSize;

  const thesisOk = thesis.trim().length >= tradingConfig.discipline.min_thesis_chars;
  const sellOk = sellReason.trim().length >= tradingConfig.discipline.min_sell_reason_chars;
  const size = Number(sizeSol);
  const liveCap = tradingConfig.execution.max_order_sol;
  const sizeRef = useRef(size);
  useEffect(() => {
    sizeRef.current = size;
  }, [size]);
  const ready = thesisOk && sellOk && size > 0 && !disabledReason && !full;
  const liveReady = thesisOk && sellOk && size > 0 && size <= liveCap && !disabledReason;
  const gateHint = disabledReason
    ? disabledReason
    : full
      ? "You already hold the most this coin allows."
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
      const fill = await api.paperBuy({
        mint,
        sizeSol: size,
        thesis: thesis.trim(),
        sellReason: sellReason.trim(),
        stopPct: Number(stopPct) || tradingConfig.exit_plan.default_stop_pct,
        ladder: defaultLadder,
        fomoConfirmed: confirmed,
      });
      apply(fill);
      setTypedSize(null);
      setOk("Paper buy filled at the live quote. Risk-reduced, not safe.");
      void refresh();
    } catch (err) {
      setError(err instanceof ApiError ? (tradeFailureText(err.message, "buy") ?? limitRefusal(err.detail, err.message)) : "Buy failed");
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
      void load();
      void refresh();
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

  const openTrade = mode === "paper" && position ? <OpenPositionCard position={position} /> : null;
  const closed = justClosed.find((row) => row.mint === mint);
  const closedTrade = mode === "paper" && !position && closed ? <ClosedPositionCard position={closed} /> : null;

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
          <span className="font-mono text-[11px] text-muted-foreground">{me ? `${paperCashSol.toFixed(3)} SOL virtual` : "Not signed in"}</span>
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
