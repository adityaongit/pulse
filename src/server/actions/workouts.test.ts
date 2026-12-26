import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "../db";
import { exercises, intradayDirty, profile } from "../db/schema";
import { addUser, freshDb, USER } from "../testing";
import { deleteWorkout, renameWorkout, saveWorkout } from "./workouts";

const h = vi.hoisted(() => ({ db: undefined as unknown, user: null as unknown, requestSync: vi.fn() }));
vi.mock("../worker", () => ({ requestSync: h.requestSync }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("../auth", async (orig) => ({ ...(await orig<object>()), currentUser: async () => h.user }));
vi.mock("../db", async (orig) => ({ ...(await orig<object>()), getDb: () => h.db as Db }));

let db: Db;
let other: number;
const as = (userId: number) => ({ userId, email: "me@example.com", name: "Me", username: "me", image: null });
const s = (iso: string) => Date.parse(iso) / 1000;
const rows = () => db.select().from(exercises).orderBy(exercises.startTs);
const dirty = async () => (await db.select({ day: intradayDirty.day }).from(intradayDirty).where(eq(intradayDirty.userId, USER))).map((r) => r.day);
const RUN = { type: "running", start: "2026-10-01T07:00", end: "2026-10-01T07:45" };
const ID = `pulse-${s("2026-10-01T01:30:00Z")}`;
const synced = { userId: USER, id: "g1", day: "2026-10-01", startTs: s("2026-10-01T01:31:00Z"), endTs: s("2026-10-01T02:14:00Z"), type: "RUNNING", name: "Run", source: "google" };

beforeAll(async () => {
  db = h.db = await freshDb();
  other = await addUser(db);
  for (const userId of [USER, other]) {
    const v = { userId, birthDate: "1990-01-01", sex: "male" as const, timeZone: "Asia/Kolkata", updatedAt: 0 };
    await db.insert(profile).values(v).onConflictDoUpdate({ target: profile.userId, set: v });
  }
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-10-02T06:00:00Z") }); // 11:30 in Kolkata
});
afterAll(() => vi.useRealTimers());
beforeEach(async () => {
  await db.delete(exercises);
  await db.delete(intradayDirty);
  h.user = as(USER);
  h.requestSync.mockClear();
});

describe("saveWorkout", () => {
  it("stores the workout on its local day, and rescores that day without asking Google", async () => {
    expect(await saveWorkout({ ...RUN, title: "  Park loop ", distanceKm: 7.42, kcal: 480 })).toEqual({ ok: true, data: { id: ID } });
    expect(await rows()).toMatchObject([
      { userId: USER, id: ID, day: "2026-10-01", startTs: s("2026-10-01T01:30:00Z"), endTs: s("2026-10-01T02:15:00Z"), type: "RUNNING", name: "Park loop", calories: 480, distanceM: 7420, source: "pulse" },
    ]);
    expect(await dirty()).toEqual(["2026-10-01"]);
    expect(h.requestSync).toHaveBeenCalledWith(expect.objectContaining({ userId: USER, pull: false }));
  });

  it("takes a timer's unix seconds, names it after its type, and keeps one row when tried again", async () => {
    const live = { type: "walking", start: s("2026-10-02T04:00:00Z"), end: s("2026-10-02T04:30:00Z") };
    const first = await saveWorkout(live);
    expect(first).toMatchObject({ ok: true });
    expect(await saveWorkout(live)).toEqual(first);
    expect(await rows()).toMatchObject([{ name: "Walking", type: "WALKING", calories: null, distanceM: null }]);
  });

  it("refuses a second activity over the same time, whoever made the first; next to it is fine", async () => {
    await db.insert(exercises).values(synced);
    expect(await saveWorkout(RUN)).toEqual({ ok: false, error: "There’s already an activity at this time" });
    expect(await saveWorkout({ ...RUN, start: "2026-10-01T07:45", end: "2026-10-01T08:15" })).toMatchObject({ ok: true });
  });

  it("validates the type, the times and the figures, and needs a session", async () => {
    const error = async (over: object) => {
      const r = await saveWorkout({ ...RUN, ...over });
      return r.ok ? null : r.error;
    };
    expect(await error({ type: "napping" })).toBe("Choose an activity");
    expect(await error({ start: "" })).toBe("Choose a time");
    expect(await error({ end: "2026-10-01T06:00" })).toBe("End after the start");
    expect(await error({ end: "2026-10-01T07:01" })).toBe("An activity needs at least 2 minutes");
    expect(await error({ start: "2026-09-29T07:00" })).toBe("An activity is 24 hours at most");
    expect(await error({ start: "2026-10-02T11:00", end: "2026-10-02T12:00" })).toBe("Can’t add an activity in the future");
    expect(await error({ start: "2025-09-01T07:00", end: "2025-09-01T08:00" })).toBe("Can’t add an activity more than a year back");
    expect(await error({ distanceKm: -1 })).toBe("Distance must be more than 0");
    expect(await error({ kcal: 0 })).toBe("Calories must be more than 0");
    h.user = null;
    expect(await error({})).toBeTruthy();
    expect(await rows()).toEqual([]);
    expect(h.requestSync).not.toHaveBeenCalled();
  });
});

describe("renameWorkout and deleteWorkout", () => {
  it("change a workout made in Pulse, and rescore its day", async () => {
    await saveWorkout(RUN);
    await db.delete(intradayDirty);
    expect(await renameWorkout({ id: ID, title: " Tempo " })).toEqual({ ok: true, data: undefined });
    expect(await rows()).toMatchObject([{ name: "Tempo" }]);
    expect(await renameWorkout({ id: ID, title: "  " })).toEqual({ ok: false, error: "Enter a name" });
    expect(await deleteWorkout({ id: ID })).toEqual({ ok: true, data: undefined });
    expect(await rows()).toEqual([]);
    expect(await dirty()).toEqual(["2026-10-01"]);
  });

  it("never touch a synced workout, or another person's", async () => {
    await db.insert(exercises).values([synced, { ...synced, userId: other, id: "pulse-9", source: "pulse" }]);
    for (const id of ["g1", "pulse-9"]) {
      expect(await renameWorkout({ id, title: "Mine" })).toMatchObject({ ok: false });
      expect(await deleteWorkout({ id })).toMatchObject({ ok: false });
    }
    h.user = null;
    expect(await deleteWorkout({ id: "g1" })).toMatchObject({ ok: false });
    expect((await rows()).map((r) => r.name)).toEqual(["Run", "Run"]);
    expect(await db.select().from(exercises).where(and(eq(exercises.userId, other), eq(exercises.id, "pulse-9")))).toHaveLength(1);
  });
});
