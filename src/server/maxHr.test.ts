import { expect, it } from "vitest";
import { sql } from "./db";
import { exercises } from "./db/schema";
import { learnMaxHr } from "./maxHr";
import { getProfile, saveProfile } from "./profile";
import { writeSamples } from "./samples";
import { addDays } from "./time";
import { freshDb, USER } from "./testing";

it("learns max heart rate from workouts once a week, only ever upwards, and never over the user's own", async () => {
  const db = await freshDb();
  await saveProfile(db, USER, { birthDate: "1990-06-15", sex: "female", maxHr: null, heightCm: 165, timeZone: "UTC" });
  const today = "2026-10-02";
  const workout = async (day: string, bpm: number) => {
    const startTs = Date.parse(`${day}T10:00:00Z`) / 1000;
    await db.insert(exercises).values({ userId: USER, id: day, day, startTs, endTs: startTs + 1800, type: "RUNNING", source: "google" });
    await writeSamples(db, "hr", USER, Array.from({ length: 1800 }, (_, k) => ({ ts: startTs + k, v: bpm })));
  };
  expect(await learnMaxHr(db, USER, { maxHrSource: "estimated" }, today)).toBe(false);
  await workout(today, 192);
  // Checked today already, so not again until next week.
  expect(await learnMaxHr(db, USER, { maxHrSource: "estimated" }, today)).toBe(false);
  const next = addDays(today, 7);
  expect(await learnMaxHr(db, USER, { maxHrSource: "set" }, next)).toBe(false);
  expect(await learnMaxHr(db, USER, { maxHrSource: "estimated" }, next)).toBe(true);
  expect((await getProfile(db, USER, next))!.maxHr).toBe(192);
  await db.execute(sql`delete from exercises`);
  await workout(addDays(today, 8), 170);
  expect(await learnMaxHr(db, USER, { maxHrSource: "estimated" }, addDays(today, 14))).toBe(false);
  expect((await getProfile(db, USER, addDays(today, 14)))!.maxHr).toBe(192);
});
