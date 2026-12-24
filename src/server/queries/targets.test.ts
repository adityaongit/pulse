// The screens that measure a person against their own targets, over the seeded demo: the Weekly plan, the daily goals,
// Nutrition and a report's Performance Assessment. Friday 2026-10-02; its ISO week runs 2026-09-28 to 2026-10-04.
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { PLAN_DEFAULTS, PLAN_KEYS, withPlanEnabled } from "@/core/algorithms/weeklyPlan";
import { DEFAULT_GOALS, GOAL_KEYS, withGoal, withTarget } from "@/lib/goals";
import { addDays } from "@/lib/url";
import type { Db } from "../db";
import { dailyMetrics, dailyValues, loggedEntries, userPrefs } from "../db/schema";
import { saveEntries } from "../log";
import { setPref } from "../prefs";
import { ctxFor, NOW, seeded, TZ, USER } from "../testing";
import { exercisesBetween, loadDays, type QueryCtx } from "./common";
import { getGoalsDay } from "./goals";
import { averagesOf, getNutrition } from "./nutrition";
import { focusText } from "./performance";
import { getReport } from "./reports";
import { getWeeklyPlan, planDays, RESISTANCE_TYPES, sessionsByDay } from "./weeklyPlan";

const TODAY = "2026-10-02";
const MONDAY = "2026-09-28";
let db: Db;
let ctx: QueryCtx;
beforeAll(async () => {
  db = await seeded();
  ctx = ctxFor(db);
});
beforeEach(async () => {
  await db.delete(userPrefs);
  await db.delete(loggedEntries);
});
const by = <T extends { key: string }>(xs: T[]) => Object.fromEntries(xs.map((x) => [x.key, x])) as Record<string, T>;

describe("Weekly plan", () => {
  it("counts strength, weights, HIIT and single lifts as strength, not cardio", () => {
    for (const t of ["STRENGTH_TRAINING", "WEIGHTLIFTING", "HIGH_INTENSITY_INTERVAL_TRAINING", "CALISTHENICS", "DEADLIFT"]) expect(RESISTANCE_TYPES.test(t), t).toBe(true);
    for (const t of ["RUNNING", "BIKING", "WALKING", "YOGA", "OTHER_WORKOUT"]) expect(RESISTANCE_TYPES.test(t), t).toBe(false);
  });

  it("counts runs and workouts of at least the shortest session; strength of any length", () => {
    const ex = (day: string, type: string, min: number) => ({ day, startTs: 1000, endTs: 1000 + min * 60, type });
    const exs = [ex(MONDAY, "RUNNING", 30), ex(MONDAY, "STRENGTH_TRAINING", 10), ex(MONDAY, "WALKING", 8), ex(TODAY, "RUNNING", 19)];
    expect(sessionsByDay(exs, 20).get(MONDAY)).toEqual({ strength: 1, runs: 1, workouts: 1 });
    expect(sessionsByDay(exs, 20).get(TODAY)).toEqual({ strength: 0, runs: 0, workouts: 0 });
    expect(sessionsByDay(exs, 15).get(TODAY)).toEqual({ strength: 0, runs: 1, workouts: 1 });
  });

  it("scores this week against the defaults, from the stored days", async () => {
    const vm = await getWeeklyPlan(TODAY, ctx);
    expect(vm).toMatchObject({ monday: MONDAY, sunday: "2026-10-04", day: TODAY, isCurrentWeek: true, elapsed: 4 });
    expect(vm.items.map((i) => i.key)).toEqual(PLAN_KEYS.filter((k) => PLAN_DEFAULTS.enabled[k]));
    const rows = await loadDays(ctx, MONDAY, TODAY);
    const days = planDays(rows, await exercisesBetween(ctx, MONDAY, TODAY));
    expect(days.map((d) => d.day)).toEqual([MONDAY, "2026-09-29", "2026-09-30", "2026-10-01", TODAY]);
    const it_ = by(vm.items);
    const zones = [...rows.values()].reduce((a, r) => a + (r.s1?.hrCount ? (r.s1.zoneSeconds[0] + r.s1.zoneSeconds[1] + r.s1.zoneSeconds[2]) / 60 : 0), 0);
    expect(zones).toBeGreaterThan(0);
    expect(it_.zone13.value).toBeCloseTo(zones, 8);
    expect(it_.consistency.value).toBe(days.findLast((d) => d.consistency !== null)?.consistency ?? null);
  });

  it("follows the stored plan: switched-off targets are gone, runs appear, and a past week is over", async () => {
    await setPref(db, USER, "weekly_plan", withPlanEnabled(withPlanEnabled(PLAN_DEFAULTS, "steps", false), "runs", true));
    const vm = await getWeeklyPlan("2026-09-20", ctx);
    expect(vm.items.map((i) => i.key)).not.toContain("steps");
    expect(by(vm.items).runs).toMatchObject({ target: 2, value: expect.any(Number) });
    expect(vm).toMatchObject({ monday: "2026-09-14", isCurrentWeek: false, elapsed: 7 });
    expect(vm.items.every((i) => ["done", "missed", "no_data"].includes(i.status))).toBe(true);
  });
});

describe("Daily goals", () => {
  it("lists the switched-on goals in order, with the day's values, a week of history and the zone-minutes week", async () => {
    const vm = await getGoalsDay(TODAY, ctx);
    const row = (await loadDays(ctx, TODAY, TODAY)).get(TODAY)!;
    expect(vm.isToday).toBe(true);
    expect(vm.goals.map((g) => g.key)).toEqual(GOAL_KEYS.filter((k) => DEFAULT_GOALS.enabled[k]));
    const g = by(vm.goals);
    expect(g.steps).toMatchObject({ value: row.metrics!.steps, target: 10_000, partial: true });
    expect(g.distance.value).toBe(row.extra.distance);
    // Sleep follows the night's own need, and a night is never partial.
    expect(g.sleep).toMatchObject({ value: row.sleep!.main!.asleepMin, partial: false });
    expect(g.sleep.target).toBeCloseTo(row.sleep!.needMin!, 9);
    expect(g.steps.history.map((h) => h.day)).toEqual(Array.from({ length: 7 }, (_, k) => addDays(TODAY, k - 6)));

    const days = await loadDays(ctx, MONDAY, TODAY);
    const azm = [...days.values()].reduce((a, r) => a + (r.extra.azm ?? 0), 0);
    expect(azm).toBeGreaterThan(0);
    expect(vm.week).toMatchObject({ total: azm, target: 150, done: azm >= 150 });
    expect(vm.week!.days.map((d) => d.day)).toEqual(Array.from({ length: 7 }, (_, k) => addDays(MONDAY, k)));
    expect(vm.week!.days.slice(5).every((d) => !d.met)).toBe(true); // the weekend is still to come
  });

  it("runs a streak of met days to yesterday while today's goal is open", async () => {
    await setPref(db, USER, "goals", withTarget(DEFAULT_GOALS, "steps", 1000));
    const steps = new Map([...(await loadDays(ctx, addDays(TODAY, -34), TODAY))].map(([d, r]) => [d, r.metrics?.steps ?? 0]));
    const s = by((await getGoalsDay(TODAY, ctx)).goals).steps;
    let expected = 0;
    for (let d = s.done ? TODAY : addDays(TODAY, -1); (steps.get(d) ?? 0) >= 1000; d = addDays(d, -1)) expected++;
    expect(expected).toBeGreaterThan(0);
    expect(s.streak).toBe(expected);
    await setPref(db, USER, "goals", withTarget(DEFAULT_GOALS, "steps", 50_000));
    expect(by((await getGoalsDay(TODAY, ctx)).goals).steps.streak).toBe(0);
  });

  it("counts water logged in Pulse before the next sync, and drops the week with its goal", async () => {
    await setPref(db, USER, "goals", withGoal(DEFAULT_GOALS, "azm", false));
    const before = by((await getGoalsDay(TODAY, ctx)).goals).water.value ?? 0;
    await saveEntries(db, USER, [{ type: "hydration-log", ts: NOW - 60, data: { ml: 250 } }], { tz: TZ, writer: null, now: NOW + 1 });
    const vm = await getGoalsDay(TODAY, ctx);
    expect(by(vm.goals).water.value).toBe(before + 250);
    expect(vm.week).toBeNull();
    expect(vm.goals.map((g) => g.key)).not.toContain("azm");
  });

  it("before any data: no values, no streaks, an 8-hour sleep need", async () => {
    const vm = await getGoalsDay(addDays(TODAY, -400), ctx);
    for (const g of vm.goals) expect(g).toMatchObject({ value: null, progress: 0, done: false, streak: 0 });
    expect(by(vm.goals).sleep.target).toBe(480);
    expect(vm.week!.total).toBe(0);
  });
});

describe("Nutrition", () => {
  it("averages each nutrient over the days that have it", () => {
    const d = (kcal: number | null, protein: number | null) => ({ day: TODAY, water: null, kcal, protein, carbs: null, fat: null });
    expect(averagesOf([d(2000, 100), d(1000, null), d(null, null)])).toEqual({ kcal: 1500, protein: 100, carbs: null, fat: null, days: 2, span: 3 });
  });

  it("adds food logged since the last sync, keeps today out of the averages, and measures days against the own target", async () => {
    const yesterday = addDays(TODAY, -1);
    await db.delete(dailyValues).where(eq(dailyValues.key, "calories_in"));
    await db.insert(dailyValues).values([{ userId: USER, day: yesterday, key: "calories_in", value: 2100 }]);
    await setPref(db, USER, "nutrition_targets", { kcal: 2000, protein: null, carbs: null, fat: null });
    await saveEntries(db, USER, [{ type: "nutrition-log", ts: NOW - 60, data: { name: "Dal", meal: "LUNCH", kcal: 600, protein: null, carbs: null, fat: null } }], { tz: TZ, writer: null, now: NOW + 1 });
    const vm = await getNutrition(ctx);
    expect(vm.totals.kcal).toBe(600);
    expect(vm.targets.kcal).toMatchObject({ value: 2000, custom: true });
    expect(vm.targets.protein.custom).toBe(false);
    expect(vm.week).toMatchObject({ kcal: 2100, days: 1, span: 7 });
    expect(vm.month.span).toBe(30);
    expect(vm.history).toHaveLength(30);
    expect(vm.history.at(-1)).toMatchObject({ day: TODAY, kcal: 600 });
    expect(vm.balance.map((b) => b.zone)).toEqual([null, null, null, null, null, "in", "under"]);
    const [m] = await db.select().from(dailyMetrics).where(eq(dailyMetrics.day, yesterday));
    expect(vm.balance[5].kcalOut).toBe(m.calories);
  });

  it("suggests protein from a weight logged in Pulse before the sync brings it home", async () => {
    await saveEntries(db, USER, [{ type: "weight", ts: NOW - 60, data: { kg: 100 } }], { tz: TZ, writer: null, now: NOW + 1 });
    expect((await getNutrition(ctx)).targets.protein.value).toBe(160);
  });
});

describe("Performance Assessment", () => {
  it("sets the week against the one before, with the biggest changes and 1-2 focus points", async () => {
    const p = (await getReport("2026-W39", ctx))!.performance;
    expect(p.sleep.map((s) => s.key)).toEqual(["slept", "nightsMet", "consistency"]);
    expect(p.activity.map((s) => s.key)).toEqual(["zone13", "zone45", "strength", "steps"]);
    expect(p.sleep[0].metric.value).toBeGreaterThan(5 * 60);
    expect(p.sleep[0].caption).toMatch(/^Need \d+:\d\d a night$/);
    expect(p.sleep[1].unit).toBe("of 7");
    expect(p.activity[0].metric.value).toBeGreaterThan(30);
    expect(p.activity[0].average).toBeTypeOf("number");
    expect(p.focus.length).toBeGreaterThanOrEqual(1);
    expect(p.focus.length).toBeLessThanOrEqual(2);
    expect(p.focus.join()).not.toMatch(/undefined|\{/);
    for (const c of p.changes) expect(c.text).toMatch(/^[+−]\d/);
  });

  it("follows the stored plan: its targets name the gaps, and runs and workouts join when on", async () => {
    const plan = withPlanEnabled(withPlanEnabled(PLAN_DEFAULTS, "runs", true), "workouts", true);
    await setPref(db, USER, "weekly_plan", { ...plan, targets: { ...plan.targets, zone13: 1500, steps: 30_000 } });
    const p = (await getReport("2026-W39", ctx))!.performance;
    expect(p.activity.map((s) => s.key)).toEqual(["zone13", "zone45", "strength", "steps", "runs", "workouts"]);
    expect(p.activity[0].caption).toMatch(/target 1500$/);
    expect(p.activity[4]).toMatchObject({ caption: "A week · target 2", metric: { value: expect.any(Number) } });
    expect(p.focus).toHaveLength(2);
    // A month's count has no weekly target to name.
    expect((await getReport("2026-09", ctx))!.performance.activity[4].caption).toBeUndefined();
  });

  it("writes a focus code's params and plurals into its sentence", () => {
    expect(focusText({ code: "gapZone13", params: { value: 60, target: 150, walks: 1 } }, "week")).toBe("You averaged 60 moderate minutes a week against 150; add 1 brisk 30-minute walk.");
    expect(focusText({ code: "riseRecoveryUp", params: { points: 4 } }, "month")).toBe("Your Recovery rose 4 points from last month; keep doing what you’re doing.");
  });
});
