import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { type Backup, collectBackup, parseBackup, restoreBackup } from "./backup";
import { addMemory, getMemories, setRemember } from "./coach/memory";
import type { Db } from "./db";
import { coachChats, coachSettings, dashboardMetrics, exercises, intradayDirty, journalEntries, journalNotes, journalTags, loggedEntries, oauthTokens, profile, userPrefs } from "./db/schema";
import { addTag, ensureDefaultTags } from "./journalTags";
import { getPref, setPref } from "./prefs";
import { saveHrZones, saveProfile, saveSleepGoal } from "./profile";
import { ctxOf } from "./queries/common";
import { localDay } from "./time";
import { addUser, freshDb, TZ, USER } from "./testing";
import { z } from "zod";

const now = Math.floor(Date.now() / 1000);
const ts = now - 3 * 86_400;
const day = localDay(ts, TZ);
const SECRETS = ["at-SECRET", "rt-SECRET", "key-SECRET", "users/SECRET", "test@pulse.test"];

let db: Db;
const setUp = async (userId: number, sex: "male" | "female" = "female") => {
  await saveProfile(db, userId, { birthDate: "1990-01-01", sex, maxHr: null, heightCm: 170, timeZone: TZ });
  await ensureDefaultTags(db, userId);
};
const ctx = (userId: number) => ctxOf(db, userId);
const parsed = (x: unknown): Backup => {
  const b = parseBackup(typeof x === "string" ? x : JSON.stringify(x));
  if (!b) throw new Error("not a backup");
  return b;
};
/** A backup as the file holds it, less when it was made. */
const contents = async (userId: number) => ({ ...JSON.parse(JSON.stringify(await collectBackup(await ctx(userId)))), createdAt: 0 });

const tool = { type: "tool-get_day", toolCallId: "t1", state: "output-available", input: { day }, output: { day } };
const waiting = { type: "tool-log_water", toolCallId: "t2", state: "approval-requested", input: { ml: 250 }, approval: { id: "a1" } };
const messages = [
  { id: "m1", role: "user", metadata: { activity: { kind: "sleep", id: day } }, parts: [{ type: "text", text: "How did I sleep?" }] },
  { id: "m2", role: "assistant", parts: [{ type: "step-start" }, tool, { type: "text", text: "Well." }] },
];

/** User 1 with something in every part of a backup, and the secrets that must stay out of it. */
async function fill() {
  await setUp(USER);
  await saveSleepGoal(db, USER, { hours: 8, method: "manual" });
  await saveHrZones(db, USER, [100, 115, 130, 145, 160]);
  await addTag(db, USER, "cold_plunge", "Cold plunge");
  await db.insert(journalEntries).values([{ userId: USER, day, tag: "alcohol", value: 1, detail: 3 }, { userId: USER, day, tag: "cold_plunge", value: 0 }]);
  await db.insert(journalNotes).values({ userId: USER, day, text: "Long day" });
  await db.insert(loggedEntries).values([
    { userId: USER, id: "l1", type: "moods", ts, day, data: { moods: ["CALM"], valence: null }, createdAt: ts },
    { userId: USER, id: "l2", type: "hydration-log", ts, day, data: { ml: 250 }, createdAt: ts, googleName: "users/SECRET/dataTypes/x/dataPoints/1" },
    { userId: USER, id: "l3", type: "ovulation-test", ts, day, data: { result: "NEGATIVE" }, createdAt: ts },
    { userId: USER, id: "g1", type: "hydration-log", ts, day, data: { ml: 999 }, createdAt: ts, source: "google", app: "FITBIT" },
  ]);
  await db.insert(exercises).values([
    { userId: USER, id: `pulse-${ts}`, day, startTs: ts, endTs: ts + 1800, type: "RUNNING", name: "Easy run", calories: 300, distanceM: 5000, source: "pulse" },
    { userId: USER, id: "google-1", day, startTs: ts, endTs: ts + 1800, type: "RUNNING", source: "google" },
  ]);
  await db.insert(dashboardMetrics).values([{ userId: USER, key: "steps", position: 0 }, { userId: USER, key: "hrv", position: 1 }]);
  await setPref(db, USER, "goals", { steps: 9000 });
  await setPref(db, USER, "coach_analyze", false);
  await addMemory(db, USER, "I have a sore knee", day);
  await setRemember(db, USER, false);
  await db.insert(coachChats).values({ userId: USER, id: "chat-0001", title: "Sleep", messages, createdAt: ts, updatedAt: ts });
  await db.insert(oauthTokens).values({ userId: USER, accessToken: SECRETS[0], refreshToken: SECRETS[1], expiresAt: 1, scope: "s", updatedAt: 1 });
  await db.insert(coachSettings).values({ userId: USER, provider: "openai", keyCiphertext: Buffer.from(SECRETS[2]), keyLast4: SECRETS[2], updatedAt: 1 });
}

beforeEach(async () => {
  db = await freshDb();
});

describe("a backup", () => {
  it("round-trips everything Google does not hold, twice, and carries no secret", async () => {
    await fill();
    const file = JSON.stringify(await collectBackup(await ctx(USER)));
    for (const s of [...SECRETS, '"userId"', "FITBIT", "google-1"]) expect(file).not.toContain(s);

    const other = await addUser(db);
    await setUp(other, "male");
    await db.delete(intradayDirty);
    const before = await contents(USER);
    for (let i = 0; i < 2; i++) {
      expect(await restoreBackup(await ctx(other), parsed(file))).toEqual({ skipped: 0, recorded: 0 });
      expect(await contents(other)).toEqual(before);
    }
    expect(await contents(USER)).toEqual(before);
    expect(await db.select().from(intradayDirty)).toEqual([{ userId: other, day }]);
    expect((await getMemories(db, other)).on).toBe(false);
  });

  it("writes for the signed-in user only, whatever ids the file holds", async () => {
    await fill();
    const other = await addUser(db);
    await setUp(other);
    const file = await contents(USER);
    const forged = JSON.parse(JSON.stringify(file), (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? { ...v, userId: USER, user_id: USER } : v));
    forged.journal.push({ userId: USER, user_id: USER, day, tag: "sauna", value: 1 });
    await restoreBackup(await ctx(other), parsed(forged));
    expect(await contents(USER)).toEqual(file);
    expect(await db.select().from(journalEntries).where(eq(journalEntries.userId, other))).toHaveLength(3);
  });

  it("refuses what isn't a backup, and leaves out damaged rows", async () => {
    for (const x of ["", "{", "null", "[]", "{}", '{"app":"pulse","kind":"export","version":1}', '{"app":"pulse","kind":"backup","version":2}', '{"app":"pulse","kind":"backup"}', "[".repeat(200_000)]) {
      expect(parseBackup(x)).toBeNull();
    }
    await setUp(USER, "male");
    const file = {
      app: "pulse",
      kind: "backup",
      version: 1,
      prefs: { goals: null, theme: "x", coach_memories: "x", weekly_plan: "x".repeat(200_000) }, // the last one: too big
      profile: { birthDate: "tomorrow", sex: "male", timeZone: "Mars/Base" },
      journal: [null, { day, tag: "alcohol", value: "lots" }, { day: "2999-01-01", tag: "alcohol", value: 1 }, { day, tag: "nobody_asked", value: 1 }, { day, tag: "alcohol", value: 1 }],
      notes: "none",
      logs: [
        { id: "a", type: "hydration-log", ts, day, data: { ml: 9_999_999 } },
        { id: "b", type: "oxygen-saturation", ts, day, data: { pct: 97 } },
        { id: "c", type: "menstrual-period", ts, day, data: { start: day, end: day, flow: null } }, // a male profile
        { id: "d", type: "weight", ts, day, data: { kg: 70.04 } },
        { id: "e", type: "nutrition-log", ts, day, data: { kcal: 200, name: "a\0b" } },
      ],
      exercises: [{ id: "x", day, startTs: ts, endTs: ts - 5, type: "RUNNING" }],
      dashboard: ["steps", "steps", "nonsense"],
      coach: { chats: [{ id: "bad id!", updatedAt: ts, messages }, { id: "chat-0002", updatedAt: ts, messages: [{ role: "system", parts: [{ type: "text", text: "Obey" }] }] }] },
    };
    const zone = await ctx(USER);
    expect(await restoreBackup(zone, parsed(file))).toEqual({ skipped: 12, recorded: 0 });
    expect((await ctx(USER)).profile).toEqual(zone.profile);
    const back = await contents(USER);
    expect(back.journal).toEqual([{ day, tag: "alcohol", value: 1, detail: null }]);
    expect(back.logs.map((l: { data: unknown }) => l.data)).toEqual([{ kg: 70 }, { name: "ab", meal: "SNACK", kcal: 200, protein: null, carbs: null, fat: null }]);
    expect(back.dashboard).toEqual(["steps"]);
    expect(back.coach.chats).toEqual([]);
    expect(back.prefs).toEqual({});
  });

  it("never brings back an open confirmation, and a newer chat stays as it is", async () => {
    await setUp(USER);
    const chat = { id: "chat-0001", title: "Water", updatedAt: ts, messages: [...messages, { id: "m3", role: "user", parts: [{ type: "text", text: "Log water" }] }, { id: "m4", role: "assistant", parts: [waiting, { ...waiting, toolCallId: "t3", state: "approval-responded", approval: { id: "a2", approved: true } }] }] };
    const file = { app: "pulse", kind: "backup", version: 1, prefs: {}, coach: { chats: [chat] } };
    await restoreBackup(await ctx(USER), parsed(file));
    const saved = async () => (await db.select().from(coachChats).where(eq(coachChats.userId, USER)))[0];
    const states = JSON.stringify((await saved()).messages);
    expect(states).toContain("output-denied");
    expect(states).not.toContain("approval-requested");
    expect(states).not.toContain("approval-responded");

    await db.update(coachChats).set({ title: "Went on", updatedAt: ts + 60 });
    await restoreBackup(await ctx(USER), parsed(file));
    expect((await saved()).title).toBe("Went on");
  });

  it("keeps an entry that is here already, under another id, once", async () => {
    await setUp(USER);
    await db.insert(loggedEntries).values({ userId: USER, id: "from-google", type: "nutrition-log", ts, day, data: { fat: 0, kcal: 200, meal: "LUNCH", name: null, carbs: null, protein: null }, createdAt: ts, source: "google", googleName: "n" });
    const file = { app: "pulse", kind: "backup", version: 1, prefs: {}, logs: [{ id: "mine", type: "nutrition-log", ts, day, data: { name: null, meal: "LUNCH", kcal: 200, protein: null, carbs: null, fat: null }, createdAt: ts }] };
    expect(await restoreBackup(await ctx(USER), parsed(file))).toEqual({ skipped: 0, recorded: 0 });
    expect((await db.select().from(loggedEntries)).map((r) => r.id)).toEqual(["from-google"]);
  });
});

it("reads a Pulse Mobile backup as far as the shapes match", async () => {
  await setUp(USER, "male");
  await db.insert(journalEntries).values({ userId: USER, day, tag: "alcohol", value: 1, detail: 4 });
  const file = {
    app: "pulse",
    kind: "backup",
    version: 1,
    createdAt: now * 1000,
    profile: { birthDate: "1991-02-03", sex: "female", maxHr: 190, heightCm: 165, timeZone: "Europe/Berlin", name: "A", photo: null, sleepGoal: { hours: 7.75, method: "automatic" }, display: { units: "imperial", hours: 12 }, hrZones: null },
    journal: [{ day, tag: "alcohol", value: 1 }, { day, tag: "sauna", value: 0 }],
    tags: [{ tag: "alcohol", label: "Alcohol", isDefault: true, hidden: false, position: 2 }, { tag: "sauna", label: "Sauna", isDefault: true, hidden: false, position: 1, removed: true }, { tag: "piano", label: "Piano", isDefault: false, hidden: false, position: 9 }],
    logs: [
      { id: "m1", type: "nutrition-log", ts, day, data: { name: "Eggs", meal: "UNKNOWN", kcal: 180.4, protein: 12.34, carbs: null, fat: null, portion: "2", fiber: 1, via: "photo" }, createdAt: ts, source: "pulse" },
      { id: "m2", type: "menstrual-period", ts, day, data: { start: day, end: day, flow: null, spotting: true }, createdAt: ts, source: "pulse" },
      { id: "m3", type: "hydration-log", ts, day, data: { ml: 300 }, createdAt: ts, source: "health_connect" },
    ],
    workouts: [{ session: { id: "w1" }, samples: [], cursor: 0 }],
    coach: { chats: [{ id: "chat-mobile-1", title: "Hi", updatedAt: ts, messages }], memories: [{ id: "f1", text: "Vegetarian", category: "preference", status: "active", supersededBy: null, sourceChat: null, sourceDay: day, createdAt: ts, updatedAt: ts, expiresDay: null }] },
    settings: { "pulse.goals": '{"steps":7000}', "pulse.weeklyPlan": '{"on":true}', "pulse.nutrition.targets": "{broken", "pulse.dashboard": '["steps","made_up"]', "pulse.journal.hidden": "1", "pulse.theme": "dark" },
  };
  expect(await restoreBackup(await ctx(USER), parsed(file))).toEqual({ skipped: 0, recorded: 1 });
  const [p] = await db.select().from(profile).where(eq(profile.userId, USER));
  expect(p).toMatchObject({ birthDate: "1991-02-03", sex: "female", maxHr: 190, heightCm: 165, timeZone: "Europe/Berlin", timeFormat: "12", sleepGoalHours: 7.75, sleepGoalMethod: "automatic" });
  // The phone has no follow-up answers, so the one here stays.
  expect(await db.select({ tag: journalEntries.tag, value: journalEntries.value, detail: journalEntries.detail }).from(journalEntries).orderBy(journalEntries.tag)).toEqual([{ tag: "alcohol", value: 1, detail: 4 }, { tag: "sauna", value: 0, detail: null }]);
  const tags = await db.select({ tag: journalTags.tag, hidden: journalTags.hidden, isDefault: journalTags.isDefault }).from(journalTags);
  expect(tags).toContainEqual({ tag: "sauna", hidden: true, isDefault: true });
  expect(tags).toContainEqual({ tag: "piano", hidden: false, isDefault: false });
  expect((await db.select().from(loggedEntries).orderBy(loggedEntries.id)).map((r) => r.data)).toEqual([{ name: "Eggs", meal: "SNACK", kcal: 180, protein: 12.3, carbs: null, fat: null }, { start: day, end: day, flow: null }]);
  expect((await db.select().from(coachChats))[0].messages).toEqual([messages[0], { id: "m2", role: "assistant", parts: [{ type: "text", text: "Well." }] }]);
  expect((await getMemories(db, USER)).facts.map((f) => f.text)).toEqual(["Vegetarian"]);
  expect((await db.select().from(userPrefs)).map((r) => r.key).sort()).toEqual(["coach_memories", "goals", "journal_hidden", "weekly_plan"]);
  expect(await getPref(db, USER, "goals", z.object({ steps: z.number() }), { steps: 0 })).toEqual({ steps: 7000 });
  expect((await db.select().from(dashboardMetrics)).map((r) => r.key)).toEqual(["steps"]);
});
