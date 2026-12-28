import { eq } from "drizzle-orm";
import { schema, type Database } from "@meme-guard/db";

/** Every coin with an open position, paper or live. These are followed whatever their age. */
export async function heldMints(db: Database): Promise<string[]> {
  const rows = await db
    .selectDistinct({ mint: schema.positions.mint })
    .from(schema.positions)
    .where(eq(schema.positions.status, "open"))
    .orderBy(schema.positions.mint);
  return rows.map((row) => row.mint);
}

/** The next `size` items from a list that may be longer than one turn can handle. */
export function rotate<T>(items: T[], cursor: number, size: number): { batch: T[]; next: number } {
  if (items.length <= size) return { batch: items, next: 0 };
  const start = cursor % items.length;
  const batch = [...items.slice(start, start + size), ...items.slice(0, Math.max(0, start + size - items.length))];
  return { batch, next: (start + size) % items.length };
}
