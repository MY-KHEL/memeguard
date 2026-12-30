import { z } from "zod";
import {
  appHealthSchema,
  candlesResponseSchema,
  holdersResponseSchema,
  tokenDetailSchema,
  riskReportSchema,
  socialIntelligenceSchema,
  socialRefreshResponseSchema,
  tokenListResponseSchema,
  tradeCandidatesResponseSchema,
  meResponseSchema,
  quotePreviewSchema,
  portfolioResponseSchema,
  paperFillResponseSchema,
  type PaperFillResponse,
  journalResponseSchema,
  type AppHealth,
  type CandleTimeframe,
  type CandlesResponse,
  type HoldersResponse,
  type RiskReportDto,
  type SocialIntelligenceDto,
  type SocialRefreshResponse,
  type TokenDetail,
  type TokenListQuery,
  type TokenListResponse,
  type TradeCandidate,
  type SessionUser,
  type PaperBuyInput,
  type LiveBuyInput,
  type PaperSellInput,
  type QuotePreview,
  type PortfolioResponse,
  type LimitOverridesDto,
  type AlertPrefs,
  type NotificationDto,
  type RegimeSnapshotDto,
  type CalibrationReport,
  notificationsResponseSchema,
  regimeSnapshotSchema,
  calibrationReportSchema,
} from "@meme-guard/shared-types";

/**
 * Typed client for the web app's own API route handlers.
 * Every response is parsed with the shared zod schema, so UI code never
 * trusts an unvalidated payload.
 */

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly detail?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T extends z.ZodTypeAny>(path: string, schema: T, init?: RequestInit): Promise<z.infer<T>> {
  const res = await fetch(path, { ...init, cache: "no-store", headers: { accept: "application/json", ...init?.headers } });
  const text = await res.text();
  let body: unknown;
  try {
    body = text.length ? JSON.parse(text) : null;
  } catch {
    throw new ApiError(res.status, `Invalid JSON from ${path}`);
  }
  const parsed = schema.safeParse(body);
  // Some 503 replies (health, candles) are normal answers in the expected shape. Any other one is an error.
  if (!res.ok && !(res.status === 503 && parsed.success)) {
    const record = typeof body === "object" && body !== null ? (body as { error?: unknown; detail?: unknown }) : null;
    const message = record && "error" in record ? String(record.error) : res.statusText;
    throw new ApiError(res.status, message || `Request to ${path} failed`, record?.detail);
  }
  if (!parsed.success) {
    throw new ApiError(res.status, `Unexpected response shape from ${path}`);
  }
  return parsed.data;
}

/** Build a query string from a partial token-list query, skipping empty values. */
export function tokenQueryString(q: Partial<TokenListQuery>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(q)) {
    if (value === undefined || value === null || value === "") continue;
    params.set(key, String(value));
  }
  const s = params.toString();
  return s ? `?${s}` : "";
}

export const api = {
  health: (): Promise<AppHealth> => request("/api/health", appHealthSchema),
  tokens: (q: Partial<TokenListQuery>, init?: RequestInit): Promise<TokenListResponse> =>
    request(`/api/tokens${tokenQueryString(q)}`, tokenListResponseSchema, init),
  token: (mint: string, init?: RequestInit): Promise<TokenDetail> =>
    request(`/api/tokens/${encodeURIComponent(mint)}`, tokenDetailSchema, init),
  candles: (mint: string, tf: CandleTimeframe, init?: RequestInit): Promise<CandlesResponse> =>
    request(`/api/tokens/${encodeURIComponent(mint)}/candles?tf=${tf}`, candlesResponseSchema, init),
  holders: (mint: string, init?: RequestInit): Promise<HoldersResponse> =>
    request(`/api/tokens/${encodeURIComponent(mint)}/holders`, holdersResponseSchema, init),
  risk: (mint: string, init?: RequestInit): Promise<RiskReportDto> =>
    request(`/api/tokens/${encodeURIComponent(mint)}/risk`, riskReportSchema, init),
  social: (mint: string, init?: RequestInit): Promise<SocialIntelligenceDto> =>
    request(`/api/tokens/${encodeURIComponent(mint)}/social`, socialIntelligenceSchema, init),
  socialRefresh: (mint: string): Promise<SocialRefreshResponse> =>
    request(`/api/tokens/${encodeURIComponent(mint)}/social/refresh`, socialRefreshResponseSchema, { method: "POST" }),
  tradeCandidates: (init?: RequestInit): Promise<{ items: TradeCandidate[]; generatedAt: string }> =>
    request("/api/trade/candidates", tradeCandidatesResponseSchema, init),
  me: (): Promise<SessionUser> => request("/api/me", meResponseSchema),
  patchSettings: (body: { limits?: LimitOverridesDto; alerts?: Partial<AlertPrefs> }): Promise<SessionUser> =>
    request("/api/me/settings", meResponseSchema, { method: "PATCH", body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
  notifications: (): Promise<{ items: NotificationDto[]; unread: number }> => request("/api/notifications", notificationsResponseSchema),
  markAllNotificationsRead: (): Promise<{ ok: boolean }> => request("/api/notifications", z.object({ ok: z.boolean() }), { method: "POST" }),
  markNotificationRead: (id: string): Promise<{ ok: boolean }> =>
    request(`/api/notifications/${id}/read`, z.object({ ok: z.boolean() }), { method: "POST" }),
  pushPublicKey: (): Promise<{ publicKey: string }> => request("/api/push", z.object({ publicKey: z.string() })),
  subscribePush: (body: { endpoint: string; p256dh: string; auth: string }): Promise<{ ok: true }> =>
    request("/api/push", z.object({ ok: z.literal(true) }), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  unsubscribePush: (endpoint: string): Promise<{ ok: true }> =>
    request("/api/push", z.object({ ok: z.literal(true) }), {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ endpoint }),
    }),
  regime: (): Promise<RegimeSnapshotDto> => request("/api/regime", regimeSnapshotSchema),
  calibration: (): Promise<CalibrationReport> => request("/api/calibration", calibrationReportSchema),
  authNonce: (wallet: string): Promise<{ wallet: string; nonce: string; issuedAt: string; message: string }> =>
    request(`/api/auth/nonce?wallet=${encodeURIComponent(wallet)}`, z.object({ wallet: z.string(), nonce: z.string(), issuedAt: z.string(), message: z.string() })),
  authVerify: (wallet: string, signature: string): Promise<{ userId: string; wallet: string }> =>
    request("/api/auth/verify", z.object({ userId: z.string(), wallet: z.string() }), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ wallet, signature }),
    }),
  authDev: (): Promise<{ userId: string; wallet: string }> =>
    request("/api/auth/dev", z.object({ userId: z.string(), wallet: z.string() }), { method: "POST" }),
  logout: (): Promise<{ ok: boolean }> => request("/api/auth/logout", z.object({ ok: z.boolean() }), { method: "POST" }),
  tradePreview: (body: { mint: string; side: "buy" | "sell"; sizeSol?: number; positionId?: string; sellPct?: number; fomoConfirmed?: boolean }): Promise<QuotePreview> =>
    request("/api/trade/preview", quotePreviewSchema, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  liveOrder: (body: {
    mint: string;
    sizeSol: number;
  }): Promise<{
    requestId: string;
    transaction: string;
    inAmountLamports: string | null;
    outAmountLamports: string | null;
    priceImpactPct: number | null;
    slippageBps: number;
  }> =>
    request(
      "/api/trade/live/order",
      z.object({
        requestId: z.string(),
        transaction: z.string(),
        inAmountLamports: z.string().nullable(),
        outAmountLamports: z.string().nullable(),
        priceImpactPct: z.number().nullable(),
        slippageBps: z.number(),
      }),
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
    ),
  liveExecute: (body: LiveBuyInput): Promise<{ positionId: string; signature: string }> =>
    request(
      "/api/trade/live/execute",
      z.object({ positionId: z.string(), signature: z.string() }),
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
    ),
  liveSellOrder: (body: {
    positionId: string;
    tokenAmount?: number;
    close?: boolean;
  }): Promise<{
    positionId: string;
    mint: string;
    tokenAmount: number;
    requestId: string;
    transaction: string;
    priceImpactPct: number | null;
    slippageBps: number;
  }> =>
    request(
      "/api/trade/live/sell/order",
      z.object({
        positionId: z.string(),
        mint: z.string(),
        tokenAmount: z.number(),
        requestId: z.string(),
        transaction: z.string(),
        priceImpactPct: z.number().nullable(),
        slippageBps: z.number(),
      }),
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
    ),
  liveSellExecute: (body: {
    positionId: string;
    requestId: string;
    signedTransaction: string;
    tokenAmount?: number;
    close?: boolean;
  }): Promise<{ positionId: string; signature: string; closed: boolean }> =>
    request(
      "/api/trade/live/sell/execute",
      z.object({ positionId: z.string(), signature: z.string(), closed: z.boolean() }),
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
    ),
  liveExitAll: (): Promise<{
    orders: Array<{
      positionId: string;
      mint: string;
      tokenAmount: number;
      transaction: string;
      requestId: string;
      priceImpactPct: number | null;
      slippageBps: number;
    }>;
    skipped: Array<{ positionId: string; mint: string; error: string }>;
    slippageBps: number;
  }> =>
    request(
      "/api/trade/live/exit-all",
      z.object({
        orders: z.array(
          z.object({
            positionId: z.string(),
            mint: z.string(),
            tokenAmount: z.number(),
            transaction: z.string(),
            requestId: z.string(),
            priceImpactPct: z.number().nullable(),
            slippageBps: z.number(),
          }),
        ),
        skipped: z.array(z.object({ positionId: z.string(), mint: z.string(), error: z.string() })),
        slippageBps: z.number(),
      }),
      { method: "POST" },
    ),
  paperBuy: (body: PaperBuyInput): Promise<PaperFillResponse> =>
    request("/api/trade/paper/buy", paperFillResponseSchema, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  paperSell: (body: PaperSellInput): Promise<PaperFillResponse> =>
    request("/api/trade/paper/sell", paperFillResponseSchema, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  portfolio: (): Promise<PortfolioResponse> => request("/api/portfolio", portfolioResponseSchema),
  journal: (): Promise<{ items: Array<{ id: string; positionId: string | null; mint: string | null; symbol: string | null; thesis: string; outcomeNotes: string | null; mistakeTag: string | null; createdAt: string }> }> =>
    request("/api/journal", journalResponseSchema),
  patchJournal: (id: string, mistakeTag: string): Promise<{ id: string }> =>
    request(`/api/journal/${id}`, z.object({ id: z.string() }), { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ mistakeTag }) }),
  ackRecheck: (id: string): Promise<{ ok: boolean }> =>
    request(`/api/positions/${id}/recheck`, z.object({ ok: z.boolean() }), { method: "POST" }),
};
