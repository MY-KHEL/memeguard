import { z } from "zod";
import { createProviderClient, type ProviderClient } from "./client";
import { fail, succeed, type ProviderDeps, type ProviderResult } from "./types";

/**
 * Helius JSON-RPC (standard Solana RPC plus DAS). Docs: https://www.helius.dev/docs
 * Auth is the api-key query parameter on https://mainnet.helius-rpc.com.
 * Phase 1 uses:
 *   - DAS getAsset         -> token metadata, supply, decimals, mint and freeze authority
 *   - getTokenLargestAccounts -> top 20 token accounts (holders list for the detail page)
 *   - getTransactionsForAddress -> a wallet's first transaction (age, funder) and a
 *     creator's trades in one coin. 10 credits a call, on every plan.
 *     https://www.helius.dev/docs/api-reference/rpc/http/gettransactionsforaddress
 *
 * Optional provider: without HELIUS_API_KEY every call returns not_configured,
 * which downstream must treat as UNVERIFIED, never as a pass.
 */

export const HELIUS_RPC_URL = "https://mainnet.helius-rpc.com";
const LIMIT_PER_MINUTE = 300;
/** History calls read archived blocks and can take much longer than other RPC calls. */
const HISTORY_TIMEOUT_MS = 20_000;
const CREATOR_TX_LIMIT = 100;

const rpcEnvelope = <T extends z.ZodTypeAny>(result: T) =>
  z.object({
    jsonrpc: z.literal("2.0").optional(),
    id: z.union([z.string(), z.number()]).optional(),
    result: result.optional(),
    error: z.object({ code: z.number().optional(), message: z.string().optional() }).optional(),
  });

const assetResultSchema = z
  .object({
    id: z.string(),
    content: z
      .object({
        metadata: z.object({ name: z.string().nullable().optional(), symbol: z.string().nullable().optional() }).passthrough().optional(),
        links: z.object({ image: z.string().nullable().optional() }).passthrough().nullable().optional(),
        json_uri: z.string().nullable().optional(),
      })
      .passthrough()
      .nullable()
      .optional(),
    authorities: z.array(z.object({ address: z.string(), scopes: z.array(z.string()).optional() })).optional(),
    mutable: z.boolean().optional(),
    burnt: z.boolean().optional(),
    token_info: z
      .object({
        supply: z.number().nullable().optional(),
        decimals: z.number().nullable().optional(),
        token_program: z.string().nullable().optional(),
        mint_authority: z.string().nullable().optional(),
        freeze_authority: z.string().nullable().optional(),
        price_info: z.object({ price_per_token: z.number().nullable().optional(), currency: z.string().optional() }).passthrough().optional(),
      })
      .passthrough()
      .nullable()
      .optional(),
  })
  .passthrough();

export interface HeliusAsset {
  mint: string;
  name: string | null;
  symbol: string | null;
  imageUrl: string | null;
  /** Raw supply in base units, as a string to avoid float loss. */
  supplyRaw: string | null;
  decimals: number | null;
  /** Supply divided by 10^decimals. */
  supplyUi: number | null;
  tokenProgram: string | null;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  mutable: boolean | null;
}

const largestAccountsSchema = z.object({
  context: z.object({ slot: z.number() }).passthrough().optional(),
  value: z.array(
    z.object({
      address: z.string(),
      amount: z.string(),
      decimals: z.number(),
      uiAmount: z.number().nullable(),
      uiAmountString: z.string().optional(),
    }),
  ),
});

export interface HeliusLargestAccount {
  /** Token account address (not the owner wallet). */
  tokenAccount: string;
  amountRaw: string;
  uiAmount: number | null;
  decimals: number;
}

export interface HeliusFirstTx {
  signature: string;
  timestamp: number | null;
  fundingSource: string | null;
}

const tokenBalanceSchema = z.object({
  accountIndex: z.number(),
  mint: z.string(),
  owner: z.string().nullable().optional(),
  uiTokenAmount: z.object({ amount: z.string(), decimals: z.number() }),
});

const historyTxSchema = z.object({
  blockTime: z.number().nullable().optional(),
  transaction: z.object({
    signatures: z.array(z.string()).min(1),
    message: z.object({ accountKeys: z.array(z.object({ pubkey: z.string() })) }),
  }),
  meta: z
    .object({
      preBalances: z.array(z.number()),
      postBalances: z.array(z.number()),
      preTokenBalances: z.array(tokenBalanceSchema).nullable().optional(),
      postTokenBalances: z.array(tokenBalanceSchema).nullable().optional(),
    })
    .nullable()
    .optional(),
});
type HistoryTx = z.infer<typeof historyTxSchema>;

const historySchema = z.object({ data: z.array(historyTxSchema), paginationToken: z.string().nullable().optional() });

export interface HeliusCreatorTrades {
  /** Sum of the coin received by the creator, in whole tokens. */
  boughtUi: number;
  /** True when any of the coin left the creator, by sale or transfer. */
  sold: boolean;
  /** False when there were more transactions than one page holds. */
  complete: boolean;
}

/**
 * Who paid for a wallet's first transaction. When the wallet received SOL, that is
 * the account that lost the most SOL. Otherwise it is whoever paid the fee.
 */
export function funderOf(tx: HistoryTx, wallet: string): string | null {
  const keys = tx.transaction.message.accountKeys.map((k) => k.pubkey);
  const payer = keys[0] && keys[0] !== wallet ? keys[0] : null;
  if (!tx.meta) return payer;
  const { preBalances, postBalances } = tx.meta;
  const change = (i: number) => (postBalances[i] ?? 0) - (preBalances[i] ?? 0);
  const own = keys.indexOf(wallet);
  if (own < 0 || change(own) <= 0) return payer;
  let funder: string | null = null;
  let biggestLoss = 0;
  keys.forEach((key, i) => {
    if (key !== wallet && change(i) < biggestLoss) {
      biggestLoss = change(i);
      funder = key;
    }
  });
  return funder ?? payer;
}

/** How much of `mint` one owner gained (positive) or lost in a transaction, in whole tokens. */
export function tokenChange(tx: HistoryTx, owner: string, mint: string): number {
  const total = (rows: z.infer<typeof tokenBalanceSchema>[] | null | undefined) =>
    (rows ?? [])
      .filter((b) => b.owner === owner && b.mint === mint)
      .reduce((sum, b) => sum + Number(b.uiTokenAmount.amount) / 10 ** b.uiTokenAmount.decimals, 0);
  return total(tx.meta?.postTokenBalances) - total(tx.meta?.preTokenBalances);
}

export interface HeliusProvider {
  isConfigured(): boolean;
  getAsset(mint: string): Promise<ProviderResult<HeliusAsset>>;
  getTokenLargestAccounts(mint: string): Promise<ProviderResult<HeliusLargestAccount[]>>;
  /** Oldest transaction of a wallet. Null means the wallet has no history at all. */
  getFirstTransaction(address: string): Promise<ProviderResult<HeliusFirstTx | null>>;
  getCreatorTrades(creator: string, mint: string): Promise<ProviderResult<HeliusCreatorTrades>>;
}

export function createHelius(deps: ProviderDeps, client?: ProviderClient): HeliusProvider {
  const apiKey = deps.env.HELIUS_API_KEY;
  const configured = Boolean(apiKey);
  const notConfigured = <T>() => Promise.resolve(fail<T>("helius", "not_configured", "HELIUS_API_KEY is not set"));

  const http =
    client ??
    createProviderClient(
      {
        name: "helius",
        baseUrl: deps.env.HELIUS_RPC_URL ?? HELIUS_RPC_URL,
        rateLimitPerMinute: LIMIT_PER_MINUTE,
        timeoutMs: 8000,
      },
      deps,
    );

  async function rpc<T>(method: string, params: unknown, schema: z.ZodType<T>, cache: { parts: Array<string | number>; ttlSeconds: number }, cost: { credits: number; timeoutMs?: number }) {
    const res = await http.request({
      path: "/",
      method: "POST",
      query: { "api-key": apiKey },
      body: { jsonrpc: "2.0", id: "meme-guard", method, params },
      schema: rpcEnvelope(schema),
      cache: { parts: [method, ...cache.parts], ttlSeconds: cache.ttlSeconds },
      ...cost,
    });
    if (!res.ok) return res as ProviderResult<T>;
    if (res.data.error || res.data.result === undefined) {
      const msg = res.data.error?.message ?? "empty result";
      const code = res.data.error?.code;
      const reason = code === -32029 ? "rate_limited" : /not found|does not exist|Invalid param/i.test(msg) ? "not_found" : "unavailable";
      return fail<T>("helius", reason, msg);
    }
    return succeed<T>("helius", res.data.result, res.fromCache);
  }

  function history(address: string, options: Record<string, unknown>, cache: { parts: string[]; ttlSeconds: number }) {
    return rpc(
      "getTransactionsForAddress",
      [address, { transactionDetails: "full", encoding: "jsonParsed", maxSupportedTransactionVersion: 1, ...options }],
      historySchema,
      cache,
      { credits: 10, timeoutMs: HISTORY_TIMEOUT_MS },
    );
  }

  return {
    isConfigured: () => configured,

    async getAsset(mint) {
      if (!configured) return notConfigured();
      const res = await rpc("getAsset", { id: mint }, assetResultSchema, { parts: [mint], ttlSeconds: 300 }, { credits: 10 });
      if (!res.ok) return res;
      const a = res.data;
      const supply = a.token_info?.supply ?? null;
      const decimals = a.token_info?.decimals ?? null;
      return succeed(
        "helius",
        {
          mint: a.id,
          name: a.content?.metadata?.name ?? null,
          symbol: a.content?.metadata?.symbol ?? null,
          imageUrl: a.content?.links?.image ?? null,
          supplyRaw: supply === null ? null : String(supply),
          decimals,
          supplyUi: supply !== null && decimals !== null ? supply / 10 ** decimals : null,
          tokenProgram: a.token_info?.token_program ?? null,
          mintAuthority: a.token_info?.mint_authority ?? null,
          freezeAuthority: a.token_info?.freeze_authority ?? null,
          mutable: a.mutable ?? null,
        },
        res.fromCache,
      );
    },

    async getTokenLargestAccounts(mint) {
      if (!configured) return notConfigured();
      const res = await rpc("getTokenLargestAccounts", [mint], largestAccountsSchema, { parts: [mint], ttlSeconds: 60 }, { credits: 1 });
      if (!res.ok) return res;
      return succeed(
        "helius",
        res.data.value.map((v) => ({ tokenAccount: v.address, amountRaw: v.amount, uiAmount: v.uiAmount, decimals: v.decimals })),
        res.fromCache,
      );
    },

    async getFirstTransaction(address) {
      if (!configured) return notConfigured();
      const res = await history(address, { sortOrder: "asc", limit: 1 }, { parts: ["first", address], ttlSeconds: 86_400 });
      if (!res.ok) return res;
      const tx = res.data.data[0];
      return succeed(
        "helius",
        tx ? { signature: tx.transaction.signatures[0]!, timestamp: tx.blockTime ?? null, fundingSource: funderOf(tx, address) } : null,
        res.fromCache,
      );
    },

    async getCreatorTrades(creator, mint) {
      if (!configured) return notConfigured();
      const res = await history(
        creator,
        { sortOrder: "asc", limit: CREATOR_TX_LIMIT, filters: { status: "succeeded", tokenTransfer: { mint } } },
        { parts: ["creator", creator, mint], ttlSeconds: 300 },
      );
      if (!res.ok) return res;
      const changes = res.data.data.map((tx) => tokenChange(tx, creator, mint));
      return succeed(
        "helius",
        {
          boughtUi: changes.reduce((sum, c) => sum + Math.max(0, c), 0),
          sold: changes.some((c) => c < 0),
          complete: !res.data.paginationToken || res.data.data.length < CREATOR_TX_LIMIT,
        },
        res.fromCache,
      );
    },
  };
}
