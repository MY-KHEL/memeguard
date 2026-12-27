/**
 * Order and timing of risk checks. One queue: coins a user asked for, coins people
 * hold, PASS coins whose report is due, coins never checked, then everything else.
 */

export type StoredVerdict = "PASS" | "BLOCKED" | "UNVERIFIED";

export interface QueueRow {
  mint: string;
  wanted: boolean;
  held: boolean;
  verdict: StoredVerdict | null;
  checkedAt: Date | null;
  nextCheckAt: Date | null;
}

/** An UNVERIFIED coin is often one failed lookup, so it is retried sooner than a BLOCKED one. */
const UNVERIFIED_RETRY_MINUTES = 5;
const MAX_GAP_MINUTES = 6 * 60;

export function queueRank(row: Pick<QueueRow, "wanted" | "held" | "verdict">): number {
  if (row.wanted) return 0;
  if (row.held) return 1;
  if (row.verdict === "PASS") return 2;
  if (row.verdict === null) return 3;
  return 4;
}

/** A user is waiting for, or has money in, this coin. The daily ceiling does not apply. */
export function isPriority(row: Pick<QueueRow, "wanted" | "held">): boolean {
  return row.wanted || row.held;
}

export function isDue(row: QueueRow, now: Date): boolean {
  return row.wanted || row.nextCheckAt === null || row.nextCheckAt.getTime() <= now.getTime();
}

/** Due rows, most urgent first. Inside one rank the longest-waiting coin goes first. */
export function orderQueue<T extends QueueRow>(rows: T[], now: Date): T[] {
  const waitingSince = (row: QueueRow) => row.nextCheckAt?.getTime() ?? 0;
  return rows
    .filter((row) => isDue(row, now))
    .sort((a, b) => queueRank(a) - queueRank(b) || waitingSince(a) - waitingSince(b));
}

/**
 * After a free market rule refused a coin: soon, because volume can come back.
 * A later date set by a full check stays, so a permanently bad coin is not paid for again.
 */
export function nextAfterMarketRefusal(previous: Pick<QueueRow, "nextCheckAt">, now: Date): Date {
  return new Date(Math.max(previous.nextCheckAt?.getTime() ?? 0, now.getTime() + UNVERIFIED_RETRY_MINUTES * 60_000));
}

/**
 * When to look again after a full check. PASS and held coins keep the normal rhythm. Others double
 * their gap each time the verdict stays the same.
 */
export function nextCheckAt(
  previous: Pick<QueueRow, "held" | "verdict" | "checkedAt" | "nextCheckAt">,
  verdict: StoredVerdict,
  now: Date,
  refreshMinutes: number,
): Date {
  const first = verdict === "UNVERIFIED" ? Math.min(UNVERIFIED_RETRY_MINUTES, refreshMinutes) : refreshMinutes;
  let gap = first;
  if (verdict !== "PASS" && previous.verdict === verdict && previous.checkedAt && previous.nextCheckAt) {
    const lastGap = (previous.nextCheckAt.getTime() - previous.checkedAt.getTime()) / 60_000;
    gap = Math.min(Math.max(lastGap * 2, first), MAX_GAP_MINUTES);
  }
  if (previous.held) gap = Math.min(gap, refreshMinutes);
  return new Date(now.getTime() + gap * 60_000);
}
