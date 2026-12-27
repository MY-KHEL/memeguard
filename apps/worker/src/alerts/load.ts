import { sql } from "drizzle-orm";
import type { Database } from "@meme-guard/db";
import type { HeldPosition, PassingCoin } from "./rules";

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Open positions of every user, paper and live, with what the alert rules need. */
export async function loadHeldPositions(db: Database): Promise<HeldPosition[]> {
  const rows = await db.execute<{
    id: string;
    user_id: string;
    mint: string;
    mode: "paper" | "live";
    entry_price: string;
    exit_plan: unknown;
    symbol: string | null;
    latest_price: string | null;
    blocked_since: string | null;
  }>(sql`
    with held as (select distinct mint from positions where status = 'open'),
    last_pass as (
      select h.mint, (select r.ts from risk_reports r where r.mint = h.mint and r.verdict = 'PASS' order by r.ts desc limit 1) as ts
      from held h
    ),
    flips as (
      select p.mint, (
        select r.id from risk_reports r
        where r.mint = p.mint and r.verdict = 'BLOCKED' and (p.ts is null or r.ts > p.ts)
        order by r.ts asc limit 1
      ) as blocked_since
      from last_pass p
    )
    select p.id, p.user_id, p.mint, p.mode, p.entry_price, p.exit_plan, t.symbol, t.latest_price, f.blocked_since
    from positions p
    join tokens t on t.mint = p.mint
    join flips f on f.mint = p.mint
    where p.status = 'open'
  `);
  return [...rows].map((row) => {
    const plan = (row.exit_plan ?? {}) as { stopPriceUsd?: unknown; ladder?: Array<{ multiple?: unknown }> };
    return {
      id: row.id,
      userId: row.user_id,
      mint: row.mint,
      mode: row.mode,
      symbol: row.symbol,
      priceUsd: num(row.latest_price),
      entryPriceUsd: num(row.entry_price) ?? 0,
      stopPriceUsd: num(plan.stopPriceUsd),
      ladder: (Array.isArray(plan.ladder) ? plan.ladder : []).flatMap((step) => num(step?.multiple) ?? []),
      blockedSinceReportId: num(row.blocked_since),
    };
  });
}

/** Coins whose latest report is a PASS that is still recent enough to act on. */
export async function loadPassingCoins(db: Database, since: Date): Promise<PassingCoin[]> {
  const from = since.toISOString();
  const rows = await db.execute<{ mint: string; symbol: string | null; score: number; ts: Date | string }>(sql`
    select t.mint, t.symbol, latest.score, latest.ts
    from tokens t
    cross join lateral (
      select r.verdict, r.score, r.ts from risk_reports r where r.mint = t.mint order by r.ts desc limit 1
    ) latest
    where t.risk_checked_at > ${from}::timestamptz
      and latest.verdict = 'PASS' and latest.score is not null and latest.ts > ${from}::timestamptz
  `);
  return [...rows].map((row) => ({ mint: row.mint, symbol: row.symbol, score: Number(row.score), reportedAt: new Date(row.ts) }));
}

/** Paper cash plus open paper positions at the latest price, in SOL. Unpriced coins count at cost. */
export async function loadPaperEquity(db: Database, solUsd: number): Promise<Map<string, number>> {
  const rows = await db.execute<{ id: string; equity: string }>(sql`
    select u.id, u.paper_balance_sol + coalesce(sum(
      case when t.latest_price is null then p.remaining_cost_sol else p.remaining_tokens * t.latest_price / ${solUsd}::numeric end
    ), 0) as equity
    from users u
    left join positions p on p.user_id = u.id and p.status = 'open' and p.mode = 'paper'
    left join tokens t on t.mint = p.mint
    group by u.id
  `);
  return new Map([...rows].map((row) => [row.id, Number(row.equity)]));
}
