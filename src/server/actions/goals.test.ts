import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import { PLAN_DEFAULTS, withPlanTarget } from "@/core/algorithms/weeklyPlan";
import { DEFAULT_GOALS, withTarget } from "@/lib/goals";
import { NO_CUSTOM } from "@/lib/nutrition";
import type { Db } from "../db";
import { userPrefs } from "../db/schema";
import { getCustomTargets, getGoals, getPlan } from "../targets";
import { addUser, freshDb, USER } from "../testing";
import { saveGoals, saveNutritionTargets, savePlan } from "./goals";

const h = vi.hoisted(() => ({ db: undefined as unknown, revalidate: vi.fn(), user: null as unknown }));
vi.mock("../auth", async (orig) => ({ ...(await orig<object>()), currentUser: async () => h.user }));
vi.mock("next/cache", () => ({ revalidatePath: h.revalidate }));
vi.mock("../db", async (orig) => ({ ...(await orig<object>()), getDb: () => h.db as Db }));

const ME = { userId: USER, email: "me@example.com", name: "Me", username: "me", image: null };
let db: Db;
let other: number;
const rows = () => db.select({ userId: userPrefs.userId, key: userPrefs.key }).from(userPrefs);

beforeAll(async () => {
  db = h.db = await freshDb();
  other = await addUser(db);
});
beforeEach(async () => {
  await db.delete(userPrefs);
  h.user = ME;
});

it("signed out, every save is refused and nothing is stored", async () => {
  h.user = null;
  for (const r of [await saveGoals(DEFAULT_GOALS), await savePlan(PLAN_DEFAULTS), await saveNutritionTargets(NO_CUSTOM)]) expect(r).toEqual({ ok: false, error: "Signed out. Sign in again." });
  expect(await rows()).toEqual([]);
});

it("stores each choice for that user only, and the defaults as nothing", async () => {
  const goals = withTarget(DEFAULT_GOALS, "steps", 12_000);
  const plan = withPlanTarget(PLAN_DEFAULTS, "strength", 3);
  const custom = { ...NO_CUSTOM, protein: 140 };
  expect([await saveGoals(goals), await savePlan(plan), await saveNutritionTargets(custom)].every((r) => r.ok)).toBe(true);
  expect([await getGoals(db, USER), await getPlan(db, USER), await getCustomTargets(db, USER)]).toEqual([goals, plan, custom]);
  expect([await getGoals(db, other), await getPlan(db, other), await getCustomTargets(db, other)]).toEqual([DEFAULT_GOALS, PLAN_DEFAULTS, NO_CUSTOM]);
  await saveGoals(DEFAULT_GOALS);
  await savePlan(PLAN_DEFAULTS);
  await saveNutritionTargets(NO_CUSTOM);
  expect(await rows()).toEqual([]);
});

it("refuses a target outside its limits, a missing one and an unknown key, writing nothing", async () => {
  expect(await saveGoals(withTarget(DEFAULT_GOALS, "steps", 5))).toEqual({ ok: false, error: "Between 1,000 and 50,000" });
  expect(await savePlan({ ...PLAN_DEFAULTS, targets: { ...PLAN_DEFAULTS.targets, strength: 9 } })).toEqual({ ok: false, error: "Between 1 and 7" });
  expect(await savePlan({ ...PLAN_DEFAULTS, minSessionMin: 1 })).toEqual({ ok: false, error: "Between 5 and 120" });
  expect(await saveNutritionTargets({ ...NO_CUSTOM, kcal: 100.5 })).toEqual({ ok: false, error: "Whole numbers only" });
  expect(await saveNutritionTargets({ kcal: null } as never)).toMatchObject({ ok: false });
  expect(await saveNutritionTargets({ ...NO_CUSTOM, bogus: 1 } as never)).toMatchObject({ ok: false });
  expect(await rows()).toEqual([]);
});
