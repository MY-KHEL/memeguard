import { CONFIG_VERSION, type RuleResult } from "@meme-guard/core";
import { eq, sql } from "drizzle-orm";
import { schema, type Database } from "@meme-guard/db";
import type { Providers } from "@meme-guard/providers";
import type { RiskStats } from "@meme-guard/shared-types";
import type Redis from "ioredis";
import { withDbWrite } from "../db-lock";
import type { Logger } from "../logger";
import { cheapGate, type CheapMarket } from "./cheap";
import { evaluateMint, solUsdPrice, WANTED_KEY } from "./gather";
import { isDue, isPriority, nextAfterMarketRefusal, nextCheckAt, orderQueue, type QueueRow, type StoredVerdict } from "./queue";

export interface RiskWorkerConfig {
  refreshMinutes: number;
  perCycle: number;
  /** Background checks stop for the day here. Wanted and held coins continue. */
  heliusDailyCredits: number;
}

/** The scanner has refreshed the coin's market data within this time. */
const FOLLOWED_MS = 60 * 60_000;

export interface RiskWorker {
  runCycle(): Promise<RiskStats>;
  stats(): RiskStats;
}

export function createRiskWorker(deps: {
  db: Database;
  redis: Redis;
  providers: Providers;
  log: Logger;
  config: RiskWorkerConfig;
  now?: () => Date;
  onVerdict?: (mint: string, verdict: string, score: number | null, band: string | null) => Promise<unknown>;
}): RiskWorker {
  const { db, redis, providers, log, config } = deps;
  const now = deps.now ?? (() => new Date());
  let running = false;
  const stats: RiskStats = {
    lastRunAt: null,
    lastCycleMs: null,
    evaluatedLastCycle: 0,
    reportsTotal: 0,
    waiting: 0,
    paused: false,
    lastError: null,
  };

  async function wantedMints(): Promise<string[]> {
    try {
      return await redis.smembers(WANTED_KEY);
    } catch (error) {
      log.warn({ err: String(error) }, "could not read risk:wanted");
      return [];
    }
  }

  /** Coins to consider: asked for, held, or still followed by the scanner. */
  async function loadCandidates(wanted: string[], current: Date): Promise<Candidate[]> {
    const followedSince = new Date(current.getTime() - FOLLOWED_MS).toISOString();
    const isWanted = wanted.length > 0 ? sql`t.mint in (${sql.join(wanted.map((mint) => sql`${mint}`), sql`, `)})` : sql`false`;
    const rows = await db.execute(sql`
      select c.*, snap.volume_5m, snap.volume_1h
      from (
        select t.mint, t.latest_volume_24h, t.latest_market_cap, t.latest_liquidity_usd, t.created_at, t.first_seen_at,
               t.risk_checked_at, t.risk_next_check_at,
               ${isWanted} as wanted,
               exists (select 1 from positions p where p.mint = t.mint and p.status = 'open') as held,
               latest.verdict as latest_verdict
        from tokens t
        left join lateral (
          select verdict from risk_reports r where r.mint = t.mint order by r.ts desc limit 1
        ) latest on true
        where ${isWanted}
           or t.last_snapshot_at > ${followedSince}::timestamptz
           or exists (select 1 from positions p where p.mint = t.mint and p.status = 'open')
      ) c
      left join lateral (
        select volume_5m, volume_1h from token_snapshots s where s.mint = c.mint order by s.ts desc limit 1
      ) snap on true
    `);
    return (rows as unknown as MarketRow[]).map((row) => ({
      mint: row.mint,
      wanted: Boolean(row.wanted),
      held: Boolean(row.held),
      verdict: row.latest_verdict,
      checkedAt: asDate(row.risk_checked_at),
      nextCheckAt: asDate(row.risk_next_check_at),
      market: row,
    }));
  }

  /** Records the check even when no report was written, so the coin waits its turn. */
  async function finishCheck(row: Candidate, at: Date, next: Date) {
    await withDbWrite(() =>
      db
        .update(schema.tokens)
        .set({ riskCheckedAt: at, riskNextCheckAt: next })
        .where(eq(schema.tokens.mint, row.mint)),
    );
    if (row.wanted) await forgetWanted([row.mint]);
  }

  async function forgetWanted(mints: string[]) {
    if (mints.length === 0) return;
    try {
      await redis.srem(WANTED_KEY, ...mints);
    } catch {
      // Redis down is already visible on health; the check itself is stored.
    }
  }

  /** True once background checks have used today's share of Helius credits. */
  async function overDailyCeiling(): Promise<boolean> {
    const usage = await providers.usage.today();
    return (usage?.find((u) => u.provider === "helius")?.credits ?? 0) >= config.heliusDailyCredits;
  }

  async function writeCheap(mint: string, current: Date, reasons: RuleResult[], verdict: "BLOCKED" | "UNVERIFIED") {
    await withDbWrite(() => db.insert(schema.riskReports).values({
      mint,
      ts: current,
      verdict,
      score: null,
      hardFailReasons: reasons.filter((r) => r.result === "fail"),
      scoreBreakdown: {
        reasons,
        unavailableSources: ["dexscreener"],
        band: null,
        cheapGate: true,
      },
      rawSources: { cheapGate: true },
      configVersion: CONFIG_VERSION,
    }));
  }

  async function persist(mint: string, current: Date) {
    const { evaluation, creatorWallet, peakLiquidityUsd, rugDetected } = await evaluateMint(mint, { db, providers, now: current });
    await withDbWrite(async () => {
    await db.insert(schema.riskReports).values({
      mint,
      ts: current,
      verdict: evaluation.verdict,
      score: evaluation.score,
      hardFailReasons: evaluation.reasons.filter((r) => r.result === "fail"),
      scoreBreakdown: {
        factors: evaluation.factors,
        reasons: evaluation.reasons,
        unavailableSources: evaluation.unavailableSources,
        dataFreshness: evaluation.dataFreshness,
        band: evaluation.band,
      },
      rawSources: { unavailable: evaluation.unavailableSources },
      configVersion: evaluation.configVersion,
    });
    await db
      .update(schema.tokens)
      .set({
        creatorWallet: creatorWallet ?? undefined,
        peakLiquidityUsd: peakLiquidityUsd !== null ? String(peakLiquidityUsd) : undefined,
        rugDetectedAt: rugDetected ? sql`coalesce(${schema.tokens.rugDetectedAt}, ${current.toISOString()}::timestamptz)` : undefined,
      })
      .where(eq(schema.tokens.mint, mint));
    });
    return evaluation;
  }

  return {
    async runCycle() {
      if (running) return stats;
      running = true;
      const current = now();
      const started = performance.now();
      let evaluated = 0;
      try {
        const wanted = await wantedMints();
        const candidates = await loadCandidates(wanted, current);
        const known = new Set(candidates.map((row) => row.mint));
        await forgetWanted(wanted.filter((mint) => !known.has(mint)));
        const solUsd = candidates.length > 0 ? await solUsdPrice(providers) : null;
        const paused = await overDailyCeiling();
        const passedMarket: Candidate[] = [];

        // The market rules are free, so every coin gets them each cycle. Only the paid checks queue.
        for (const row of candidates) {
          const gate = cheapGate(toMarket(row.market, solUsd, current));
          if (gate.verdict === "PASS") {
            passedMarket.push(row);
            continue;
          }
          if (shouldWriteCheap(row.verdict, gate.verdict)) {
            await writeCheap(row.mint, current, gate.reasons, gate.verdict);
            if (deps.onVerdict) await deps.onVerdict(row.mint, gate.verdict, null, null);
            evaluated += 1;
          } else if (!isDue(row, current)) continue;
          await finishCheck(row, current, nextAfterMarketRefusal(row, current));
        }
        const full = orderQueue(passedMarket, current).filter((row) => !paused || isPriority(row));

        const ordered = full.slice(0, config.perCycle);
        stats.waiting = full.length - ordered.length;
        stats.paused = paused;
        log.info({ followed: candidates.length, full: ordered.length, waiting: stats.waiting, cheap: evaluated, paused }, "risk cycle picked mints");
        for (const row of ordered) {
          const { mint } = row;
          const startedAt = now();
          try {
            log.info({ mint }, "evaluating mint");
            const evaluation = await persist(mint, startedAt);
            await finishCheck(row, startedAt, nextCheckAt(row, evaluation.verdict, startedAt, config.refreshMinutes));
            if (deps.onVerdict) await deps.onVerdict(mint, evaluation.verdict, evaluation.score, evaluation.band);
            evaluated += 1;
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            log.warn({ mint, err: message }, "risk evaluate failed for mint");
            try {
              await withDbWrite(() => db.insert(schema.riskReports).values({
                mint,
                ts: startedAt,
                verdict: "UNVERIFIED",
                score: null,
                hardFailReasons: [],
                scoreBreakdown: {
                  reasons: [
                    {
                      rule: "evaluate",
                      result: "unverified",
                      value: null,
                      threshold: null,
                      detail: "evaluation failed; fail closed",
                    },
                  ],
                },
                rawSources: { error: message },
                configVersion: CONFIG_VERSION,
              }));
              await finishCheck(row, startedAt, nextCheckAt(row, "UNVERIFIED", startedAt, config.refreshMinutes));
              if (deps.onVerdict) await deps.onVerdict(mint, "UNVERIFIED", null, null);
              evaluated += 1;
            } catch (writeError) {
              log.warn({ mint, err: String(writeError) }, "could not persist UNVERIFIED report");
            }
          }
        }
        const [count] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.riskReports);
        stats.evaluatedLastCycle = evaluated;
        stats.reportsTotal = count?.n ?? 0;
        stats.lastError = null;
        log.info({ evaluated, queued: ordered.length, reports: stats.reportsTotal, ms: Math.round(performance.now() - started) }, "risk cycle complete");
      } catch (error) {
        stats.lastError = error instanceof Error ? error.message : String(error);
        log.error({ err: stats.lastError }, "risk cycle failed");
      } finally {
        stats.lastRunAt = current.toISOString();
        stats.lastCycleMs = Math.round(performance.now() - started);
        running = false;
      }
      return stats;
    },
    stats: () => stats,
  };
}

interface Candidate extends QueueRow {
  market: MarketRow;
}

interface MarketRow {
  mint: string;
  latest_volume_24h: string | number | null;
  latest_market_cap: string | number | null;
  latest_liquidity_usd: string | number | null;
  created_at: Date | string | null;
  first_seen_at: Date | string | null;
  volume_5m: string | number | null;
  volume_1h: string | number | null;
  latest_verdict: StoredVerdict | null;
  risk_checked_at: Date | string | null;
  risk_next_check_at: Date | string | null;
  wanted: boolean;
  held: boolean;
}

function shouldWriteCheap(latest: string | null, next: "BLOCKED" | "UNVERIFIED"): boolean {
  if (next === "BLOCKED") return latest !== "BLOCKED";
  return latest === null || latest === "PASS";
}

function toMarket(row: MarketRow | undefined, solUsd: number | null, current: Date): CheapMarket {
  const born = asDate(row?.created_at ?? null) ?? asDate(row?.first_seen_at ?? null);
  return {
    volume24hUsd: num(row?.latest_volume_24h),
    volume5mUsd: num(row?.volume_5m),
    volume1hUsd: num(row?.volume_1h),
    marketCapUsd: num(row?.latest_market_cap),
    liquidityUsd: num(row?.latest_liquidity_usd),
    ageHours: born ? (current.getTime() - born.getTime()) / 3_600_000 : null,
    solUsd,
  };
}

function num(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const n = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(n) ? n : null;
}

function asDate(value: Date | string | null): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}
