/** Client-side Meme Guard PNL share card. Native canvas only; no private keys. */

export interface PnlCardInput {
  symbol: string;
  mintShort: string;
  mode: "paper" | "live";
  pnlSol: number;
  pnlPct: number | null;
  investedSol: number;
  holdMs: number;
  investedUsd?: number | null;
  pnlUsd?: number | null;
  atIso?: string | null;
}

export function signedSolText(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(3)} SOL`;
}

export function signedPctText(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(1)}%`;
}

/** Compact hold time like Trojan: `1m 46s`, `2h 3m`, `1d 4h`. */
export function formatHoldDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "—";
  const totalSec = Math.floor(ms / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const days = Math.floor(totalSec / 86_400);
  const hours = Math.floor((totalSec % 86_400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
}

export function pnlCardFilename(symbol: string, pnlSol: number): string {
  const tag = !Number.isFinite(pnlSol) ? "pnl" : pnlSol >= 0 ? "win" : "loss";
  const safe = symbol.replace(/[^a-zA-Z0-9_-]+/g, "").slice(0, 24) || "coin";
  return `memeguard-${safe}-${tag}.png`;
}

function tone(pnlSol: number): { fg: string; left: string; candle: string; gainTitle: string } {
  if (!(pnlSol > 0) && !(pnlSol < 0)) {
    return { fg: "#a1a1aa", left: "#18181b", candle: "#71717a", gainTitle: "Current PNL" };
  }
  if (pnlSol > 0) {
    return { fg: "#10b981", left: "#052e1c", candle: "#10b981", gainTitle: "Current Gain" };
  }
  return { fg: "#e11d48", left: "#3f0a16", candle: "#e11d48", gainTitle: "Current Loss" };
}

function solAmountText(value: number, signed: boolean): string {
  if (!Number.isFinite(value)) return "—";
  if (!signed) return Math.abs(value).toFixed(3);
  if (value > 0) return `+${value.toFixed(3)}`;
  return value.toFixed(3);
}

function usdText(value: number | null | undefined, signed: boolean): string | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const abs = Math.abs(value);
  const body = abs >= 100 ? abs.toFixed(0) : abs.toFixed(2);
  if (!signed) return `$${body}`;
  if (value > 0) return `+$${body}`;
  if (value < 0) return `-$${body}`;
  return `$${body}`;
}

function drawCandles(
  ctx: CanvasRenderingContext2D,
  opts: { x0: number; y0: number; w: number; h: number; up: boolean; color: string },
) {
  const count = 9;
  const gap = 10;
  const bodyW = Math.max(8, (opts.w - gap * (count + 1)) / count);
  let base = opts.up ? opts.y0 + opts.h * 0.72 : opts.y0 + opts.h * 0.28;
  for (let i = 0; i < count; i++) {
    const step = opts.up ? -(8 + (i % 3) * 6) : 8 + (i % 3) * 6;
    const open = base;
    const close = base + step;
    const high = Math.min(open, close) - 10 - (i % 2) * 6;
    const low = Math.max(open, close) + 10 + ((i + 1) % 2) * 6;
    const x = opts.x0 + gap + i * (bodyW + gap) + bodyW / 2;
    ctx.strokeStyle = opts.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, high);
    ctx.lineTo(x, low);
    ctx.stroke();
    const top = Math.min(open, close);
    const height = Math.max(4, Math.abs(close - open));
    ctx.fillStyle = opts.color;
    ctx.globalAlpha = 0.85;
    ctx.fillRect(x - bodyW / 2, top, bodyW, height);
    ctx.globalAlpha = 1;
    base = close;
  }
}

/** Draw a 1200×675 Trojan-style share card (no characters) and download PNG. Browser-only. */
export function downloadPnlCard(input: PnlCardInput): void {
  if (typeof document === "undefined") return;
  const width = 1200;
  const height = 675;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const colors = tone(input.pnlSol);
  const rightBg = "#0a0a0a";
  const muted = "#a1a1aa";
  const ink = "#fafafa";
  const mono = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
  const sans = "ui-sans-serif, system-ui, sans-serif";

  ctx.fillStyle = rightBg;
  ctx.fillRect(0, 0, width, height);

  // Left wedge (diagonal)
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(width * 0.42, 0);
  ctx.lineTo(width * 0.12, height);
  ctx.lineTo(0, height);
  ctx.closePath();
  ctx.clip();
  ctx.fillStyle = colors.left;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle =
    input.pnlSol > 0 ? "rgba(16,185,129,0.18)" : input.pnlSol < 0 ? "rgba(225,29,72,0.18)" : "rgba(113,113,122,0.12)";
  ctx.fillRect(0, 0, width * 0.5, height);
  drawCandles(ctx, {
    x0: 24,
    y0: 80,
    w: width * 0.34,
    h: height - 140,
    up: input.pnlSol >= 0,
    color: colors.candle,
  });
  ctx.restore();

  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(width * 0.42, 0);
  ctx.lineTo(width * 0.12, height);
  ctx.stroke();

  // Brand top-right
  ctx.fillStyle = ink;
  ctx.font = `700 34px ${sans}`;
  const brand = "MEME GUARD";
  ctx.fillText(brand, width - 64 - ctx.measureText(brand).width, 64);
  ctx.fillStyle = muted;
  ctx.font = `600 14px ${sans}`;
  const sub = "ON SOLANA";
  ctx.fillText(sub, width - 64 - ctx.measureText(sub).width, 88);

  const leftCol = 520;

  // Pair
  ctx.fillStyle = ink;
  ctx.font = `700 40px ${sans}`;
  ctx.fillText(`${input.symbol}/SOL`, leftCol, 200);

  // Big %
  ctx.fillStyle = colors.fg;
  ctx.font = `800 96px ${mono}`;
  ctx.fillText(signedPctText(input.pnlPct), leftCol, 310);

  // Hold duration
  ctx.fillStyle = ink;
  ctx.font = `500 22px ${mono}`;
  ctx.fillText(`⏱  ${formatHoldDuration(input.holdMs)}`, leftCol, 350);

  // Invested / Gain columns
  const col1 = leftCol;
  const col2 = 860;
  const rowY = 430;
  const invested = solAmountText(input.investedSol, false);
  const gained = solAmountText(input.pnlSol, true);

  ctx.fillStyle = muted;
  ctx.font = `600 18px ${sans}`;
  ctx.fillText("Invested", col1, rowY);
  ctx.fillStyle = colors.fg;
  ctx.fillText(colors.gainTitle, col2, rowY);

  ctx.font = `700 36px ${mono}`;
  ctx.fillStyle = ink;
  ctx.fillText(invested, col1, rowY + 48);
  const investedW = ctx.measureText(invested).width;
  ctx.fillStyle = muted;
  ctx.font = `600 16px ${mono}`;
  ctx.fillText("SOL", col1 + investedW + 12, rowY + 48);

  ctx.font = `700 36px ${mono}`;
  ctx.fillStyle = colors.fg;
  ctx.fillText(gained, col2, rowY + 48);
  const gainedW = ctx.measureText(gained).width;
  ctx.font = `600 16px ${mono}`;
  ctx.fillText("SOL", col2 + gainedW + 12, rowY + 48);

  const investedUsd = usdText(input.investedUsd, false);
  const pnlUsd = usdText(input.pnlUsd, true);
  ctx.font = `500 18px ${mono}`;
  if (investedUsd) {
    ctx.fillStyle = muted;
    ctx.fillText(investedUsd, col1, rowY + 78);
  }
  if (pnlUsd) {
    ctx.fillStyle = colors.fg;
    ctx.fillText(pnlUsd, col2, rowY + 78);
  }

  const modeLabel = input.mode === "paper" ? "PAPER" : "LIVE";
  ctx.fillStyle = muted;
  ctx.font = `500 18px ${sans}`;
  ctx.fillText(`${modeLabel} · Risk-reduced, not safe.`, leftCol, 620);

  const href = canvas.toDataURL("image/png");
  const a = document.createElement("a");
  a.href = href;
  a.download = pnlCardFilename(input.symbol, input.pnlSol);
  a.click();
}
