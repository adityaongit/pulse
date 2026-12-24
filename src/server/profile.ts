// The person's profile (U19): one row per user, written by onboarding and Settings › Profile.
import { z } from "zod";
import { ZONE_BPM, zoneBoundsError } from "@/core/engine/strain";
import { isTimeZone } from "@/lib/timeZone";
import { and, eq, inArray } from "drizzle-orm";
import { type Db, sql } from "./db";
import { dailyValues, profile } from "./db/schema";
import { LEARNED_MAX_HR_KEY } from "./maxHr";
import { wholeYears } from "./time";

export type Profile = {
  birthDate: string;
  sex: "male" | "female";
  maxHr: number;
  /** "set": the user's own; "learned": from their workouts (maxHr.ts); "estimated": 208 − 0.7 × age. */
  maxHrSource: "set" | "learned" | "estimated";
  /** The Pulse engine's max HR: the user's own, else 220 − age. */
  engineMaxHr: number;
  heightCm: number | null;
  waistCm: number | null;
  /** Null: 7.5 h. */
  sleepGoal: { hours: number; method: "manual" | "automatic" } | null;
  /** The user's own lower bounds of zones 1 to 5, bpm; null: 50, 60, 70, 80 and 90 % of max HR. */
  hrZones: number[] | null;
  /** IANA zone: the person's days start at local midnight there. */
  timeZone: string;
  /** How clock times are shown. Display only. */
  timeFormat: "24" | "12";
};

/** What onboarding and Settings submit. Ages 13 to 100: under 13 Google accounts are restricted anyway. */
export const ProfileInput = z.object({
  birthDate: z.iso.date().refine((d) => {
    const age = wholeYears(d, new Date().toISOString().slice(0, 10));
    return age >= 13 && age <= 100;
  }, "Enter a birth date between 13 and 100 years ago"),
  sex: z.enum(["male", "female"], "Choose one"),
  maxHr: z.coerce.number().int().min(100, "Between 100 and 240").max(240, "Between 100 and 240").nullable(),
  heightCm: z.coerce.number().min(100, "Between 100 and 250 cm").max(250, "Between 100 and 250 cm").nullable(),
  // Left out (onboarding, an older form): the stored value stays.
  waistCm: z.coerce.number().min(40, "Between 40 and 200 cm").max(200, "Between 40 and 200 cm").nullable().optional(),
  timeZone: z.string().refine(isTimeZone, "Choose a time zone"),
  /** Omitted on onboarding: 24-hour until Settings changes it. */
  timeFormat: z.enum(["24", "12"]).optional(),
});
export type ProfileInput = z.infer<typeof ProfileInput>;

/**
 * The stored profile with max HR resolved, or null before onboarding. Max HR: the user's own wins; else Tanaka,
 * 208 - 0.7 * age, raised to the one learned from their workouts. Not the top of Google's PEAK zone: Google sends a flat 220 there for everyone (seen 2026-10-05),
 * which put every zone and Strain's heart-rate reserve too high.
 */
export async function getProfile(db: Db, userId: number, today = new Date().toISOString().slice(0, 10)): Promise<Profile | null> {
  const [row] = await db.select().from(profile).where(eq(profile.userId, userId));
  if (!row) return null;
  const latest = await latestValues(db, userId);
  const tanaka = Math.round(208 - 0.7 * wholeYears(row.birthDate, today));
  const learned = latest.get(LEARNED_MAX_HR_KEY) ?? null;
  return {
    birthDate: row.birthDate,
    sex: row.sex,
    maxHr: row.maxHr ?? Math.max(tanaka, learned ?? 0),
    maxHrSource: row.maxHr !== null ? "set" : learned !== null && learned > tanaka ? "learned" : "estimated",
    engineMaxHr: row.maxHr ?? 220 - wholeYears(row.birthDate, today),
    // The user's own height wins; else the latest from Google (sync's `height` job).
    heightCm: row.heightCm ?? latest.get("height_cm") ?? null,
    waistCm: row.waistCm,
    sleepGoal: row.sleepGoalHours === null ? null : { hours: row.sleepGoalHours, method: row.sleepGoalMethod ?? "manual" },
    hrZones: row.hrZones,
    timeZone: row.timeZone,
    timeFormat: row.timeFormat,
  };
}

/** Google's latest height and the learned max HR, both kept in daily_values on day "latest". */
const latestValues = async (db: Db, userId: number) => {
  const t = dailyValues;
  const rows = await db
    .select({ key: t.key, v: t.value })
    .from(t)
    .where(and(eq(t.userId, userId), eq(t.day, "latest"), inArray(t.key, ["height_cm", LEARNED_MAX_HR_KEY])));
  return new Map(rows.map((r) => [r.key, r.v]));
};

/**
 * Saves the profile. Returns true when a scoring input changed (age, sex, height, waist, max HR, time zone),
 * which marks every day for recompute. A clock-format-only save still writes the row and returns false.
 */
export async function saveProfile(db: Db, userId: number, input: ProfileInput, now = Math.floor(Date.now() / 1000)): Promise<boolean> {
  const timeFormat = input.timeFormat ?? "24";
  const [before] = await db.select().from(profile).where(eq(profile.userId, userId));
  const waistCm = input.waistCm === undefined ? (before?.waistCm ?? null) : input.waistCm;
  const row = { birthDate: input.birthDate, sex: input.sex, maxHr: input.maxHr, heightCm: input.heightCm, waistCm, timeZone: input.timeZone, timeFormat, updatedAt: now };
  const scoringSame =
    !!before && before.birthDate === row.birthDate && before.sex === row.sex && before.maxHr === row.maxHr && before.heightCm === row.heightCm && before.waistCm === waistCm && before.timeZone === row.timeZone;
  if (scoringSame && before.timeFormat === timeFormat) return false;
  await db.transaction(async (tx) => {
    await tx.insert(profile).values({ userId, ...row }).onConflictDoUpdate({ target: profile.userId, set: row });
    if (!scoringSame) await rescoreAll(tx, userId);
  });
  return !scoringSame;
}

/** Marks every day for the next recompute. */
const rescoreAll = (db: Db, userId: number) =>
  db.execute(sql`insert into intraday_dirty (user_id, day)
    select distinct user_id, day from daily_metrics where user_id = ${userId} on conflict do nothing`);

export const SleepGoalInput = z.object({ hours: z.number().min(4, "Between 4 and 12 hours").max(12, "Between 4 and 12 hours"), method: z.enum(["manual", "automatic"]) });
export type SleepGoalInput = z.infer<typeof SleepGoalInput>;

/** Settings › Goals: saves the sleep goal. The Sleep Score is measured against it, so a new one rescores the history. */
export async function saveSleepGoal(db: Db, userId: number, goal: SleepGoalInput) {
  await db.transaction(async (tx) => {
    const [before] = await tx.select({ h: profile.sleepGoalHours }).from(profile).where(eq(profile.userId, userId));
    if (!before) return;
    await tx.update(profile).set({ sleepGoalHours: goal.hours, sleepGoalMethod: goal.method }).where(eq(profile.userId, userId));
    if (before.h !== goal.hours) await rescoreAll(tx, userId);
  });
}

/** Why zone bounds can't be the person's own, as Settings says it. */
const ZONE_ERROR = {
  count: "Enter a whole number of bpm for each zone.",
  range: `Each zone starts between ${ZONE_BPM.min} and ${ZONE_BPM.max} bpm.`,
  order: "Each zone has to start above the one before it.",
  max: "Zone 5 has to start below your max heart rate.",
} as const;

/** Settings › Goals: the person's own zone starts in bpm, or null for 50 to 90 % of max HR. Strain is scored on them, so a change rescores the history. */
export async function saveHrZones(db: Db, userId: number, zones: number[] | null): Promise<{ error: string } | { changed: boolean }> {
  const p = await getProfile(db, userId);
  if (!p) return { error: "Finish setting up your profile first." };
  const why = zones && zoneBoundsError(zones, p.engineMaxHr);
  if (why) return { error: ZONE_ERROR[why] };
  if (JSON.stringify(p.hrZones) === JSON.stringify(zones)) return { changed: false };
  await db.transaction(async (tx) => {
    await tx.update(profile).set({ hrZones: zones }).where(eq(profile.userId, userId));
    await rescoreAll(tx, userId);
  });
  return { changed: true };
}

/** The user's time zone alone (one cheap read), or null before onboarding. */
export async function userTimeZone(db: Db, userId: number): Promise<string | null> {
  const [r] = await db.select({ tz: profile.timeZone }).from(profile).where(eq(profile.userId, userId));
  return r?.tz ?? null;
}
