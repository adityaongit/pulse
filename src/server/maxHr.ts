// Max HR learned from workout heart rate, for a profile without its own (as Pulse Mobile's src/pipeline/index.ts does).
// Weekly, the 99.5th percentile of the last year's workout heart rate (artefacts dropped, at least 600 readings,
// estimateHRmax), whole bpm. It only ever rises, and only by LEARNED_MAX_HR_STEP or more, so stage 1 (keyed on max HR)
// doesn't churn. Null until a workout shows one.
import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { estimateHRmax, exerciseHrForMax } from "@/core/scoring/strain";
import type { Db } from "./db";
import { dailyValues, exercises } from "./db/schema";
import { readHr } from "./samples";
import { addDays, daysBetween } from "./time";

/** daily_values keys (on day "latest") holding the learned max HR and the day it was last checked (epoch days). */
export const LEARNED_MAX_HR_KEY = "learned_max_hr";
const CHECKED_KEY = "learned_max_hr_checked";
/** Workout heart rate from this many days back is read. */
const LEARN_DAYS = 365;
/** How often, in days, it is checked again. */
const CHECK_EVERY_DAYS = 7;
export const LEARNED_MAX_HR_STEP = 2;

/** Checks once a week; true when the learned max HR moved, so the caller reads the profile again. */
export async function learnMaxHr(db: Db, userId: number, profile: { maxHrSource: string }, today: string): Promise<boolean> {
  if (profile.maxHrSource === "set") return false;
  const t = dailyValues;
  const rows = await db
    .select({ key: t.key, value: t.value })
    .from(t)
    .where(and(eq(t.userId, userId), eq(t.day, "latest"), inArray(t.key, [LEARNED_MAX_HR_KEY, CHECKED_KEY])));
  const stored = rows.find((r) => r.key === LEARNED_MAX_HR_KEY)?.value ?? null;
  const checked = rows.find((r) => r.key === CHECKED_KEY)?.value ?? null;
  const todayN = daysBetween("1970-01-01", today);
  if (checked != null && todayN - checked >= 0 && todayN - checked < CHECK_EVERY_DAYS) return false;
  const e = exercises;
  const sessions = await db
    .select({ startTs: e.startTs, endTs: e.endTs })
    .from(e)
    .where(and(eq(e.userId, userId), gte(e.day, addDays(today, 1 - LEARN_DAYS)), lte(e.day, today)));
  const bpm: number[] = [];
  // A loop, not push(...xs): one long workout holds enough readings to overflow the stack as call arguments.
  for (const s of sessions) for (const b of exerciseHrForMax(await readHr(db, userId, s.startTs, s.endTs + 1))) bpm.push(b);
  const est = estimateHRmax(bpm, null);
  const observed = est.source === "observed" ? Math.round(est.hrmax) : null;
  const moved = observed != null && (stored == null || observed >= stored + LEARNED_MAX_HR_STEP);
  for (const [key, value] of [...(moved ? [[LEARNED_MAX_HR_KEY, observed] as const] : []), [CHECKED_KEY, todayN] as const]) {
    await db.insert(t).values({ userId, day: "latest", key, value }).onConflictDoUpdate({ target: [t.userId, t.day, t.key], set: { value } });
  }
  return moved;
}
