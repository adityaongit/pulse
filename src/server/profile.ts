// The person's profile (U19): one row per user, written by onboarding and Settings › Profile.
import { z } from "zod";
import type { Vo2Source } from "@/core/algorithms/cooper";
import { isTimeZone } from "@/lib/timeZone";
import { and, eq } from "drizzle-orm";
import { type Db, sql } from "./db";
import { dailyValues, profile } from "./db/schema";
import { wholeYears } from "./time";

export type Profile = {
  birthDate: string;
  sex: "male" | "female";
  maxHr: number;
  /** "set": the user's own; "estimated": 208 − 0.7 × age. */
  maxHrSource: "set" | "estimated";
  heightCm: number | null;
  /** IANA zone: the person's days start at local midnight there. */
  timeZone: string;
  /** How clock times are shown. Display only. */
  timeFormat: "24" | "12";
  /** Which VO2 max the Fitness page and Health hub show. */
  vo2MaxSource: Vo2Source;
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
  timeZone: z.string().refine(isTimeZone, "Choose a time zone"),
  /** Omitted on onboarding: 24-hour until Settings changes it. */
  timeFormat: z.enum(["24", "12"]).optional(),
  /** Omitted except by the Fitness source toggle: Fitbit until chosen. */
  vo2MaxSource: z.enum(["fitbit", "cooper"]).optional(),
});
export type ProfileInput = z.infer<typeof ProfileInput>;

/**
 * The stored profile with max HR resolved, or null before onboarding. Max HR: the user's own wins; else Tanaka,
 * 208 - 0.7 * age. Not the top of Google's PEAK zone: Google sends a flat 220 there for everyone (seen 2026-10-05),
 * which put every zone and Strain's heart-rate reserve too high.
 */
export async function getProfile(db: Db, userId: number, today = new Date().toISOString().slice(0, 10)): Promise<Profile | null> {
  const [row] = await db.select().from(profile).where(eq(profile.userId, userId));
  if (!row) return null;
  const height = row.heightCm ?? (await googleHeight(db, userId));
  return {
    birthDate: row.birthDate,
    sex: row.sex,
    maxHr: row.maxHr ?? Math.round(208 - 0.7 * wholeYears(row.birthDate, today)),
    maxHrSource: row.maxHr !== null ? "set" : "estimated",
    // The user's own height wins; else the latest from Google (sync's `height` job).
    heightCm: height,
    timeZone: row.timeZone,
    timeFormat: row.timeFormat,
    vo2MaxSource: row.vo2MaxSource,
  };
}

const googleHeight = async (db: Db, userId: number) => {
  const [r] = await db
    .select({ v: dailyValues.value })
    .from(dailyValues)
    .where(and(eq(dailyValues.userId, userId), eq(dailyValues.day, "latest"), eq(dailyValues.key, "height_cm")));
  return r?.v ?? null;
};

/**
 * Saves the profile. Returns true when a scoring input changed (age, sex, height, max HR, time zone),
 * which marks every day for recompute. A clock-format-only save still writes the row and returns false.
 */
export async function saveProfile(db: Db, userId: number, input: ProfileInput, now = Math.floor(Date.now() / 1000)): Promise<boolean> {
  const [before] = await db.select().from(profile).where(eq(profile.userId, userId));
  const timeFormat = input.timeFormat ?? "24";
  const vo2MaxSource = input.vo2MaxSource ?? before?.vo2MaxSource ?? "fitbit";
  const row = { birthDate: input.birthDate, sex: input.sex, maxHr: input.maxHr, heightCm: input.heightCm, timeZone: input.timeZone, timeFormat, vo2MaxSource, updatedAt: now };
  const scoringSame =
    !!before && before.birthDate === row.birthDate && before.sex === row.sex && before.maxHr === row.maxHr && before.heightCm === row.heightCm && before.timeZone === row.timeZone;
  if (scoringSame && before.timeFormat === timeFormat && before.vo2MaxSource === vo2MaxSource) return false;
  await db.transaction(async (tx) => {
    await tx.insert(profile).values({ userId, ...row }).onConflictDoUpdate({ target: profile.userId, set: row });
    if (!scoringSame) {
      await tx.execute(sql`insert into intraday_dirty (user_id, day)
        select distinct user_id, day from daily_metrics where user_id = ${userId} on conflict do nothing`);
    }
  });
  return !scoringSame;
}

/** The user's time zone alone (one cheap read), or null before onboarding. */
export async function userTimeZone(db: Db, userId: number): Promise<string | null> {
  const [r] = await db.select({ tz: profile.timeZone }).from(profile).where(eq(profile.userId, userId));
  return r?.tz ?? null;
}
