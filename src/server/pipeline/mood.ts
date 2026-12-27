// Logged moods as a journal behaviour, as in Pulse Mobile: "Pleasant mood". A day whose last logged mood is pleasant
// answers yes, one whose last mood is neutral or unpleasant answers no; a day without a mood, or a mood without a
// valence, says nothing. Journal impact (stage 2) and Insights read it beside the check-in's answers.
import { and, eq } from "drizzle-orm";
import type { Db } from "../db";
import { loggedEntries } from "../db/schema";

export const MOOD_TAG = "mood_pleasant";
export const MOOD_LABEL = "Pleasant mood";

export type MoodRow = { day: string; ts: number; data: unknown };

export function moodEntries(rows: readonly MoodRow[]): { day: string; tag: string; value: number }[] {
  const last = new Map<string, { ts: number; valence: string }>();
  for (const r of rows) {
    const valence = (r.data as { valence?: string | null }).valence;
    if (!valence) continue;
    const prev = last.get(r.day);
    if (!prev || r.ts >= prev.ts) last.set(r.day, { ts: r.ts, valence });
  }
  return [...last].map(([day, m]) => ({ day, tag: MOOD_TAG, value: m.valence === "PLEASANT" ? 1 : 0 }));
}

export async function readMoods(db: Db, userId: number) {
  const l = loggedEntries;
  return moodEntries(await db.select({ day: l.day, ts: l.ts, data: l.data }).from(l).where(and(eq(l.userId, userId), eq(l.type, "moods"))));
}
