import { and, eq, ne } from "drizzle-orm";
import { judgeSubmissions } from "@/infrastructure/db/schema";
import type { DrizzleDb } from "@/infrastructure/db/client";

/**
 * A Starter may finish one full loop on a drill above their tier: the very first one they ever
 * touch. It used to be keyed on "no drill logged today", which never changed for someone who judged
 * without logging, so every premium drill stayed open.
 */
export async function isOnFirstDrill(
  orm: DrizzleDb,
  userId: string,
  itemId: string,
): Promise<boolean> {
  const other = await orm
    .select({ id: judgeSubmissions.id })
    .from(judgeSubmissions)
    .where(and(eq(judgeSubmissions.userId, userId), ne(judgeSubmissions.itemId, itemId)))
    .limit(1);
  return other.length === 0;
}
