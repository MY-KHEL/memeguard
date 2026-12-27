"use client";

import { createContext, useContext, useState, type ReactNode } from "react";

export type TradeMode = "paper" | "live";

interface TradeModeValue {
  mode: TradeMode;
  setMode: (mode: TradeMode) => void;
  liveEnabled: boolean;
}

export const TradeModeContext = createContext<TradeModeValue | null>(null);

export function TradeModeProvider({ liveEnabled, children }: { liveEnabled: boolean; children: ReactNode }) {
  const [mode, setMode] = useState<TradeMode>("paper");
  return <TradeModeContext.Provider value={{ mode, setMode, liveEnabled }}>{children}</TradeModeContext.Provider>;
}

export function TradeModeSwitch() {
  const ctx = useContext(TradeModeContext);
  if (!ctx) return null;
  return (
    <div className="mt-3 max-w-xs">
      <ModeButtons mode={ctx.mode} onChange={ctx.setMode} />
      {ctx.mode === "live" ? <LiveModeNote enabled={ctx.liveEnabled} /> : null}
    </div>
  );
}

export function ModeButtons({ mode, onChange }: { mode: TradeMode; onChange: (mode: TradeMode) => void }) {
  return (
    <div role="radiogroup" aria-label="Trade mode" className="flex rounded-lg bg-muted p-0.5 text-xs">
      {(["paper", "live"] as const).map((value) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={mode === value}
          onClick={() => onChange(value)}
          className={`min-h-8 flex-1 rounded-md px-3 ${mode === value ? "bg-card font-medium text-foreground shadow-sm" : "text-muted-foreground"}`}
        >
          {value === "paper" ? "Paper" : "Live"}
        </button>
      ))}
    </div>
  );
}

export function LiveModeNote({ enabled }: { enabled: boolean }) {
  return (
    <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
      {enabled
        ? "Live builds a Jupiter swap for the signed-in wallet. After you sign, Meme Guard lands it through Jupiter and records the trade only once it is confirmed. Max size and allowlist caps apply."
        : "Live stays off until LIVE_TRADING is on, the kill switch is off, and your wallet is on LIVE_ALLOWLIST. Choosing Live here does not send a transaction."}
    </p>
  );
}
