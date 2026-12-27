// A person's own choices (user_prefs), one JSON value per key. Whatever is stored is parsed by its owner's zod schema on
// the way out, so an old or damaged value falls back to the default instead of breaking a screen.
import { and, eq } from "drizzle-orm";
import type { z } from "zod";
import type { Db } from "./db";
import { userPrefs } from "./db/schema";

/** Every key in use. Add one here before storing it: the backup and the isolation test read this list. */
export const PREF_KEYS = ["weekly_plan", "goals", "nutrition_targets", "journal_hidden", "home_layout", "breathe_log", "coach_memories", "coach_analyze"] as const;
export type PrefKey = (typeof PREF_KEYS)[number];

export async function getPref<T>(db: Db, userId: number, key: PrefKey, schema: z.ZodType<T>, fallback: T): Promise<T> {
  const [r] = await db.select({ data: userPrefs.data }).from(userPrefs).where(and(eq(userPrefs.userId, userId), eq(userPrefs.key, key)));
  const parsed = r ? schema.safeParse(r.data) : null;
  return parsed?.success ? parsed.data : fallback;
}

/** Stores a value the caller has already validated; null removes the row, back to the defaults. */
export async function setPref(db: Db, userId: number, key: PrefKey, data: unknown): Promise<void> {
  if (data === null) {
    await db.delete(userPrefs).where(and(eq(userPrefs.userId, userId), eq(userPrefs.key, key)));
    return;
  }
  const updatedAt = Math.floor(Date.now() / 1000);
  await db.insert(userPrefs).values({ userId, key, data, updatedAt }).onConflictDoUpdate({ target: [userPrefs.userId, userPrefs.key], set: { data, updatedAt } });
}
