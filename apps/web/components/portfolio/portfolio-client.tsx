"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { VersionedTransaction } from "@solana/web3.js";
import type { PortfolioResponse } from "@meme-guard/shared-types";
import { api, ApiError } from "@/lib/api-client";
import { useSession } from "@/components/wallet/session-provider";
import { useLive, useWatchMintsStable } from "@/lib/live";
import { fmtPct, fmtPrice, fmtUsd, shortAddress } from "@/lib/format";
import { notifyPaperFill } from "@/lib/paper-position";
import { liveMark, pnlClass } from "@/lib/trading/live-mark";
import { downloadPnlCard, signedSolText } from "@/lib/trading/pnl-card";
import { realizedReturnPct } from "@/lib/trading/realized-pct";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function PortfolioClient() {
  const { me } = useSession();
  const { signTransaction } = useWallet();
  const { positionRev, ticks } = useLive();
  const [data, setData] = useState<PortfolioResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [exitBusy, setExitBusy] = useState(false);
  const [actionNote, setActionNote] = useState<string | null>(null);

  useEffect(() => {
    if (!me) return;
    void api
      .portfolio()
      .then((p) => {
        setData(p);
        setError(null);
      })
      .catch((err: unknown) => setError(err instanceof ApiError ? err.message : "Could not load portfolio"));
  }, [me, positionRev]);

  useWatchMintsStable(data?.open.map((p) => p.mint) ?? []);

  if (!me) return <p className="text-sm text-muted-foreground">Sign in to see paper positions. No seed phrase is ever requested.</p>;
  if (error) return <p className="text-sm text-red-600">{error}</p>;
  if (!data) return <p className="text-sm text-muted-foreground">Loading portfolio…</p>;

  const liveEquity =
    data.equitySol +
    data.open.reduce((sum, p) => {
      const next = liveMark(p, ticks[p.mint]?.priceUsd ?? null).unrealizedPnlSol;
      if (next === null || p.unrealizedPnlSol === null) return sum;
      return sum + (next - p.unrealizedPnlSol);
    }, 0);

  const openLive = data.open.filter((p) => p.mode === "live");
  const canLiveExit = Boolean(me.liveTrading && me.liveAllowlisted && !me.liveKillSwitch && signTransaction);

  async function closeLive(positionId: string) {
    if (!signTransaction) {
      setActionNote("This wallet cannot sign a transaction.");
      return;
    }
    setBusyId(positionId);
    setActionNote(null);
    try {
      const order = await api.liveSellOrder({ positionId, close: true });
      const bytes = Uint8Array.from(atob(order.transaction), (c) => c.charCodeAt(0));
      const signed = await signTransaction(VersionedTransaction.deserialize(bytes));
      await api.liveSellExecute({
        positionId,
        close: true,
        requestId: order.requestId,
        signedTransaction: bytesToBase64(signed.serialize()),
      });
      notifyPaperFill();
      setData(await api.portfolio());
      setActionNote("Live close confirmed.");
    } catch (err) {
      setActionNote(err instanceof ApiError ? err.message : err instanceof Error ? err.message : "Live close failed");
    } finally {
      setBusyId(null);
    }
  }

  async function exitAllLive() {
    if (!signTransaction) {
      setActionNote("This wallet cannot sign a transaction.");
      return;
    }
    setExitBusy(true);
    setActionNote(null);
    try {
      const batch = await api.liveExitAll();
      let closed = 0;
      for (const order of batch.orders) {
        const bytes = Uint8Array.from(atob(order.transaction), (c) => c.charCodeAt(0));
        const signed = await signTransaction(VersionedTransaction.deserialize(bytes));
        await api.liveSellExecute({
          positionId: order.positionId,
          close: true,
          requestId: order.requestId,
          signedTransaction: bytesToBase64(signed.serialize()),
        });
        closed += 1;
      }
      notifyPaperFill();
      setData(await api.portfolio());
      const skipNote = batch.skipped.length ? ` · ${batch.skipped.length} skipped` : "";
      setActionNote(`Exit all: ${closed} confirmed${skipNote}. Slippage ${batch.slippageBps / 100}%.`);
    } catch (err) {
      setActionNote(err instanceof ApiError ? err.message : err instanceof Error ? err.message : "Exit all failed");
    } finally {
      setExitBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Paper cash" value={`${data.paperBalanceSol.toFixed(3)} SOL`} />
        <Stat label="Equity" value={`${liveEquity.toFixed(3)} SOL`} />
        <Stat label="Exposure" value={`${data.exposureSol.toFixed(3)} SOL`} />
        <Stat
          label="Limits"
          value={data.dailyLossLocked ? "Daily loss lock" : data.cooldownUntil ? "Cooldown" : `${data.limits.maxPctPerCoin}% / ${data.limits.maxOpenPositions} open`}
        />
      </div>
      {data.dailyLossLocked ? (
        <p className="rounded-md border border-amber-300/60 bg-amber-50 p-3 text-sm dark:border-amber-400/30 dark:bg-amber-950/40">
          Daily-loss lock is on. New paper buys are blocked until the next UTC day.
        </p>
      ) : null}
      {openLive.length > 0 && canLiveExit ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" disabled={exitBusy} onClick={() => void exitAllLive()}>
            {exitBusy ? "Exiting…" : "Exit all live"}
          </Button>
          <p className="text-xs text-muted-foreground">Builds slippage-capped sell orders; you sign each in the wallet.</p>
        </div>
      ) : null}
      {actionNote ? <p className="text-xs text-muted-foreground">{actionNote}</p> : null}

      {data.open.length === 0 ? (
        <p className="text-sm text-muted-foreground">No open positions.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {data.open.map((p) => {
            const tick = ticks[p.mint];
            const marked = liveMark(p, tick?.priceUsd ?? null);
            const pnlText =
              marked.unrealizedPnlSol === null ? "—" : `${marked.unrealizedPnlSol > 0 ? "+" : ""}${marked.unrealizedPnlSol.toFixed(3)}`;
            return (
              <li key={p.id}>
                <Card size="sm">
                  <CardContent className="text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Link href={`/explore/${p.mint}`} className="font-medium hover:underline">
                        {p.symbol ?? shortAddress(p.mint)}
                      </Link>
                      <span className="font-mono text-xs">
                        <span className="text-muted-foreground">
                          {p.mode === "live" ? "Live · " : "Paper · "}mark {fmtUsd(marked.priceUsd)} ·{" "}
                        </span>
                        <span className={pnlClass(marked.unrealizedPnlSol)}>
                          uPnL {pnlText} SOL ({fmtPct(marked.unrealizedPct)})
                        </span>
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">Thesis: {p.thesis}</p>
                    {p.stopHit ? (
                      <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
                        Stop level hit. Stops on thin liquidity can slip or fail.
                      </p>
                    ) : null}
                    {p.ladderHits.length ? (
                      <p className="mt-1 text-xs text-muted-foreground">Ladder hit: {p.ladderHits.map((m) => `${m}x`).join(", ")}</p>
                    ) : null}
                    {p.recheck ? (
                      <div className="mt-2 rounded-md bg-black/[0.03] p-2 text-xs dark:bg-white/[0.04]">
                        This position is up substantially. Would you buy it now at this price?
                        <button
                          type="button"
                          className="ml-2 underline"
                          onClick={() => void api.ackRecheck(p.id).then(() => api.portfolio().then(setData))}
                        >
                          Acknowledged
                        </button>
                      </div>
                    ) : null}
                    {p.mode === "paper" ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="mt-2"
                        disabled={busyId === p.id}
                        onClick={() => {
                          setBusyId(p.id);
                          void api
                            .paperSell({ positionId: p.id, close: true })
                            .then(() => {
                              notifyPaperFill();
                              return api.portfolio().then(setData);
                            })
                            .finally(() => setBusyId(null));
                        }}
                      >
                        {busyId === p.id ? "Selling…" : "Close paper"}
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="mt-2"
                        disabled={busyId === p.id || !canLiveExit}
                        onClick={() => void closeLive(p.id)}
                      >
                        {busyId === p.id ? "Signing…" : "Close live"}
                      </Button>
                    )}
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      {data.closed.length > 0 ? (
        <div className="mt-2 flex flex-col gap-3">
          <h2 className="text-sm font-medium">Closed</h2>
          <ul className="flex flex-col gap-3">
            {data.closed.slice(0, 20).map((p) => {
              const realized = p.realizedPnlSol;
              const investedSol = p.sizeSol > 0 ? p.sizeSol : p.remainingCostSol;
              const realizedPct = realizedReturnPct(realized, investedSol);
              return (
                <li key={p.id}>
                  <Card size="sm">
                    <CardContent className="text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Link href={`/explore/${p.mint}`} className="font-medium hover:underline">
                          {p.symbol ?? shortAddress(p.mint)}
                        </Link>
                        <span className={`font-mono text-xs ${pnlClass(realized)}`}>
                          {realized === null ? "—" : signedSolText(realized)}
                          {realizedPct !== null ? ` (${fmtPct(realizedPct)})` : ""}
                        </span>
                      </div>
                      <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                        Entry {fmtPrice(p.entryPriceUsd)}
                        {p.exitPriceUsd !== null ? ` · Exit ${fmtPrice(p.exitPriceUsd)}` : ""}
                        {p.mode === "paper" ? " · Paper" : " · Live"}
                      </p>
                      {realized !== null ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="mt-2"
                          onClick={() => {
                            const openedMs = new Date(p.openedAt).getTime();
                            const closedMs = p.closedAt ? new Date(p.closedAt).getTime() : Date.now();
                            const holdMs =
                              Number.isFinite(openedMs) && Number.isFinite(closedMs) ? Math.max(0, closedMs - openedMs) : 0;
                            downloadPnlCard({
                              symbol: p.symbol ?? shortAddress(p.mint),
                              mintShort: shortAddress(p.mint),
                              mode: p.mode,
                              pnlSol: realized,
                              pnlPct: realizedPct,
                              investedSol,
                              holdMs,
                              atIso: p.closedAt,
                            });
                          }}
                        >
                          Download PNL
                        </Button>
                      ) : null}
                    </CardContent>
                  </Card>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Card size="sm">
      <CardContent>
        <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className="mt-1 font-mono text-sm">{value}</p>
      </CardContent>
    </Card>
  );
}
