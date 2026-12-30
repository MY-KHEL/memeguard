import { z } from "zod";
import { createProviderClient, type ProviderClient } from "./client";
import { succeed, WAITING_USER, type ProviderDeps, type ProviderResult } from "./types";

/**
 * Jupiter Swap API V2. Docs: https://developers.jup.ag/docs/swap/index.md
 * Sell simulation uses GET /swap/v2/order without a taker so we get a quote
 * and never a transaction to sign. Keyless access is 0.5 rps; a free key is 1 rps.
 */

export const JUPITER_BASE_URL = "https://api.jup.ag";
export const SOL_MINT = "So11111111111111111111111111111111111111112";
/** Long enough to reuse a preview made a moment ago, short enough that a fill uses a fresh price. */
const QUOTE_TTL_SECONDS = 3;

const orderSchema = z
  .object({
    inputMint: z.string().optional(),
    outputMint: z.string().optional(),
    inAmount: z.string().optional(),
    outAmount: z.string().optional(),
    priceImpact: z.number().nullable().optional(),
    priceImpactPct: z.union([z.string(), z.number()]).nullable().optional(),
    routePlan: z
      .array(z.object({ swapInfo: z.object({ label: z.string().optional() }).passthrough().optional() }).passthrough())
      .optional(),
    errorCode: z.union([z.string(), z.number()]).nullable().optional(),
    errorMessage: z.string().nullable().optional(),
    error: z.string().nullable().optional(),
    transaction: z.string().nullable().optional(),
    requestId: z.string().nullable().optional(),
  })
  .passthrough();

export interface JupiterSellQuote {
  quoted: boolean;
  /** Percent lost to price impact. 0 or higher, null when unknown. */
  priceImpactPct: number | null;
  outAmountLamports: string | null;
  inAmountLamports: string | null;
  routeLabels: string[];
  reason?: "no_route" | "error";
  code?: string;
}

export interface JupiterSwapQuote extends JupiterSellQuote {
  inputMint: string;
  outputMint: string;
}

/** Unsigned swap. `transaction` is present only when Jupiter built one for `taker`. */
export interface JupiterSwapOrder extends JupiterSwapQuote {
  transaction: string | null;
  requestId: string | null;
}

/** Result of POST /swap/v2/execute. Success means Jupiter confirmed the landing. */
export interface JupiterExecuteResult {
  status: "Success" | "Failed";
  signature: string | null;
  code: number | null;
  totalInputAmount: string | null;
  totalOutputAmount: string | null;
  error?: string;
}

export interface JupiterProvider {
  isConfigured(): boolean;
  quoteSwap(opts: { inputMint: string; outputMint: string; amountRaw: string; slippageBps?: number; waitingUser?: boolean }): Promise<ProviderResult<JupiterSwapQuote>>;
  /** GET /swap/v2/order with taker. Returns a transaction for the wallet to sign. Never signs. */
  buildSwapOrder(opts: {
    inputMint: string;
    outputMint: string;
    amountRaw: string;
    taker: string;
    slippageBps?: number;
    /** Optional; when > 0 passed as priorityFeeLamports on /order. */
    priorityFeeLamports?: number;
  }): Promise<ProviderResult<JupiterSwapOrder>>;
  /**
   * POST /swap/v2/execute with a wallet-signed transaction. Never holds a private key.
   * Landing and confirmation are Jupiter's; Success means the swap is on-chain.
   */
  executeSwap(opts: { signedTransaction: string; requestId: string }): Promise<ProviderResult<JupiterExecuteResult>>;
  simulateSell(opts: { mint: string; amountRaw: string }): Promise<ProviderResult<JupiterSellQuote>>;
}

const executeSchema = z
  .object({
    status: z.enum(["Success", "Failed"]).optional(),
    signature: z.string().nullable().optional(),
    code: z.number().nullable().optional(),
    totalInputAmount: z.string().nullable().optional(),
    totalOutputAmount: z.string().nullable().optional(),
    error: z.string().nullable().optional(),
  })
  .passthrough();

/**
 * Percent lost to price impact: 0 or higher, null when Jupiter did not say.
 * V2 `priceImpact` is a percentage where a loss is negative (-0.1 means 0.1% lost).
 * The deprecated `priceImpactPct` is a 0-1 ratio; its sign varied, so either counts as a loss.
 */
function impactPct(data: z.infer<typeof orderSchema>): number | null {
  if (typeof data.priceImpact === "number" && Number.isFinite(data.priceImpact)) return Math.max(0, 0 - data.priceImpact);
  const raw = data.priceImpactPct;
  if (raw === null || raw === undefined || raw === "") return null;
  const ratio = Number(raw);
  return Number.isFinite(ratio) ? Math.abs(ratio) * 100 : null;
}

export function createJupiter(deps: ProviderDeps, client?: ProviderClient): JupiterProvider {
  const apiKey = deps.env.JUPITER_API_KEY;
  const perMinute = apiKey ? 60 : 30;
  const http =
    client ??
    createProviderClient(
      {
        name: "jupiter",
        baseUrl: deps.env.JUPITER_BASE_URL ?? JUPITER_BASE_URL,
        rateLimitPerMinute: deps.background ? Math.floor((perMinute * 2) / 3) : perMinute,
        timeoutMs: 8000,
        defaultHeaders: apiKey ? { "x-api-key": apiKey } : undefined,
      },
      deps,
    );

  function mapOrder(
    d: z.infer<typeof orderSchema>,
    opts: { inputMint: string; outputMint: string; amountRaw: string; withTransaction: boolean },
  ): JupiterSwapOrder {
    const labels = (d.routePlan ?? []).map((r) => r.swapInfo?.label).filter((l): l is string => Boolean(l));
    const transaction = opts.withTransaction && d.transaction ? d.transaction : null;
    const noRoute = Boolean(d.errorCode || d.errorMessage || d.error) || !d.outAmount || (opts.withTransaction && !transaction);
    if (noRoute) {
      return {
        quoted: false,
        priceImpactPct: null,
        outAmountLamports: null,
        inAmountLamports: d.inAmount ?? opts.amountRaw,
        routeLabels: [],
        inputMint: opts.inputMint,
        outputMint: opts.outputMint,
        transaction: null,
        requestId: null,
        reason: d.errorCode || d.errorMessage || d.error || (opts.withTransaction && !transaction) ? "error" : "no_route",
        code: d.errorCode != null ? String(d.errorCode) : undefined,
      };
    }
    return {
      quoted: true,
      priceImpactPct: impactPct(d),
      outAmountLamports: d.outAmount ?? null,
      inAmountLamports: d.inAmount ?? opts.amountRaw,
      routeLabels: labels,
      inputMint: opts.inputMint,
      outputMint: opts.outputMint,
      transaction,
      requestId: d.requestId ?? null,
    };
  }

  return {
    isConfigured: () => Boolean(apiKey),

    async quoteSwap({ inputMint, outputMint, amountRaw, slippageBps = 100, waitingUser = false }) {
      const res = await http.request({
        path: "/swap/v2/order",
        query: { inputMint, outputMint, amount: amountRaw, slippageBps },
        schema: orderSchema,
        cache: { parts: ["swap", inputMint, outputMint, amountRaw, String(slippageBps)], ttlSeconds: QUOTE_TTL_SECONDS },
        ...(waitingUser ? WAITING_USER : {}),
      });
      if (!res.ok) return res;
      const order = mapOrder(res.data, { inputMint, outputMint, amountRaw, withTransaction: false });
      return succeed("jupiter", order, res.fromCache);
    },

    async buildSwapOrder({ inputMint, outputMint, amountRaw, taker, slippageBps = 100, priorityFeeLamports }) {
      const res = await http.request({
        path: "/swap/v2/order",
        query: {
          inputMint,
          outputMint,
          amount: amountRaw,
          taker,
          slippageBps,
          ...(priorityFeeLamports && priorityFeeLamports > 0
            ? { priorityFeeLamports }
            : {}),
        },
        schema: orderSchema,
      });
      if (!res.ok) return res;
      return succeed("jupiter", mapOrder(res.data, { inputMint, outputMint, amountRaw, withTransaction: true }), false);
    },

    async executeSwap({ signedTransaction, requestId }) {
      const res = await http.request({
        path: "/swap/v2/execute",
        method: "POST",
        body: { signedTransaction, requestId },
        schema: executeSchema,
        bucket: "jupiter-execute",
        bucketLimitPerMinute: 50,
        timeoutMs: 60_000,
      });
      if (!res.ok) return res;
      const d = res.data;
      return succeed(
        "jupiter",
        {
          status: d.status === "Success" ? "Success" : "Failed",
          signature: d.signature && d.signature.length > 0 ? d.signature : null,
          code: typeof d.code === "number" ? d.code : null,
          totalInputAmount: d.totalInputAmount ?? null,
          totalOutputAmount: d.totalOutputAmount ?? null,
          error: d.error ?? undefined,
        },
        false,
      );
    },

    async simulateSell({ mint, amountRaw }) {
      return this.quoteSwap({ inputMint: mint, outputMint: SOL_MINT, amountRaw });
    },
  };
}
