// Daily goals: how far `day` has come toward each target the person set, with a week of history for the streaks, and
// Active Zone Minutes against the weekly target.
import { GOAL_KEYS, GOAL_META, type GoalKey, type Goals } from "@/lib/goals";
import { addDays, weekOf } from "@/lib/url";
import { totalsBetween } from "../log";
import { getGoals } from "../targets";
import { type DayRow, finite, loadDays, nightNeedMin, type QueryCtx, todayOf } from "./common";

/** One day of a goal: the value so far, the day's target, and whether it was met. */
type GoalDay = { day: string; value: number | null; target: number; done: boolean };

export type GoalRow = GoalDay & {
  key: GoalKey;
  /** 0-1, 0 with no value. */
  progress: number;
  /** Today's running total, still accruing. */
  partial: boolean;
  /** The 7 days ending on `day`, oldest first. */
  history: { day: string; done: boolean }[];
  /** Consecutive days met ending on `day` (or the day before, while today's still runs), within the last 5 weeks. */
  streak: number;
};

export type GoalsWeek = {
  /** Active Zone Minutes from Monday through `day`. */
  total: number;
  target: number;
  done: boolean;
  /** Monday to Sunday; `met`: the day reached the daily goal. */
  days: { day: string; met: boolean }[];
};

export type GoalsVM = {
  day: string;
  isToday: boolean;
  /** The switched-on goals, in catalogue order. */
  goals: GoalRow[];
  /** Active Zone Minutes against the weekly target; null while that goal is off. */
  week: GoalsWeek | null;
};

/** Streaks look back this far. */
const WINDOW = 35;
/** The sleep need before Pulse has scored a night. */
const DEFAULT_NEED_MIN = 8 * 60;

type Day = DayRow & { water: number | null };

function valueOf(key: GoalKey, r: Day | undefined): number | null {
  if (!r) return null;
  const v = key === "steps" ? r.metrics?.steps : key === "sleep" ? r.sleep?.main?.asleepMin : key === "water" ? r.water : r.extra[key];
  return finite(v) ? v : null;
}

/** Sleep's target follows the night's need, or the latest known one before a night without a score. */
function targetOf(key: GoalKey, goals: Goals, rows: Map<string, Day>, day: string): number {
  if (key !== "sleep") return goals.targets[key];
  for (let k = 0; k < WINDOW; k++) {
    const need = nightNeedMin(rows.get(addDays(day, -k))?.sleep);
    if (finite(need) && need > 0) return need;
  }
  return DEFAULT_NEED_MIN;
}

/** The person's goals for `day`. */
export async function getGoalsDay(day: string, ctx: QueryCtx): Promise<GoalsVM> {
  const isToday = day === todayOf(ctx);
  const [monday] = weekOf(day);
  const from = addDays(day, 1 - WINDOW);
  // Water logged in Pulse since the last sync is not in the roll-up yet, so it comes from the log's own totals.
  const [goals, loaded, totals] = await Promise.all([getGoals(ctx.db, ctx.userId), loadDays(ctx, from, day), totalsBetween(ctx.db, ctx.userId, from, day)]);
  const water = new Map(totals.map((t) => [t.day, t.water]));
  const rows = new Map([...loaded].map(([d, r]) => [d, { ...r, water: water.get(d) ?? null }]));
  const dayOf = (key: GoalKey, d: string): GoalDay => {
    const value = valueOf(key, rows.get(d));
    const target = targetOf(key, goals, rows, d);
    return { day: d, value, target, done: value !== null && value >= target };
  };

  const list = GOAL_KEYS.filter((k) => goals.enabled[k]).map((key): GoalRow => {
    const current = dayOf(key, day);
    const partial = GOAL_META[key].partialToday && isToday;
    // Today counts once it is met; until then the streak runs to yesterday (as the Steps screen counts it).
    let d = partial && !current.done ? addDays(day, -1) : day;
    let streak = 0;
    while (d >= from && dayOf(key, d).done) {
      streak++;
      d = addDays(d, -1);
    }
    return {
      ...current,
      key,
      progress: current.value === null ? 0 : Math.min(1, Math.max(0, current.value / current.target)),
      partial,
      history: Array.from({ length: 7 }, (_, k) => addDays(day, k - 6)).map((h) => ({ day: h, done: dayOf(key, h).done })),
      streak,
    };
  });

  let week: GoalsWeek | null = null;
  if (goals.enabled.azm) {
    // Days after `day` are not loaded, so they read as nothing yet.
    const days = Array.from({ length: 7 }, (_, k) => addDays(monday, k)).map((d) => ({ day: d, value: valueOf("azm", rows.get(d)) }));
    const total = days.reduce((a, d) => a + (d.value ?? 0), 0);
    week = { total, target: goals.targets.azmWeek, done: total >= goals.targets.azmWeek, days: days.map((d) => ({ day: d.day, met: d.value !== null && d.value >= goals.targets.azm })) };
  }
  return { day, isToday, goals: list, week };
}
