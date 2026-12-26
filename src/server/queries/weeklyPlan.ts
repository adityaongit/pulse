// The Weekly plan: the week holding `day` against the person's weekly targets, with pace and streaks of weeks met.
// The scoring is pure (src/core/algorithms/weeklyPlan.ts); this maps the stored days into it.
import { STRENGTH_TYPES } from "@/core/algorithms/healthspan";
import { HISTORY_WEEKS, MIN_SESSION, PLAN_KEYS, weeklyPlan, type PlanDay, type WeekPlan } from "@/core/algorithms/weeklyPlan";
import { addDays, weekOf } from "@/lib/url";
import { getPlan } from "../targets";
import { activityKind, type DayRow, type ExerciseRow, exercisesBetween, finite, loadDays, nightNeedMin, type QueryCtx, todayOf } from "./common";

/** Workout types that count as a strength session: Pulse Age's strength types, HIIT, and the single lifts a session can be recorded as. */
export const RESISTANCE_TYPES = new RegExp(`${STRENGTH_TYPES.source}|HIGH_INTENSITY_INTERVAL|BARBELL|BENCH_PRESS|DEADLIFT|DUMBBELL|LAT_PULL_DOWN|SQUAT|LUNGE`);

/** `isCurrentWeek`: the week holding today. */
export type WeeklyPlanVM = WeekPlan & { isCurrentWeek: boolean };

type Sessions = { strength: number; runs: number; workouts: number };

/** Strength sessions per day, and runs and workouts of any kind at least `minMin` minutes long. */
export function sessionsByDay(exs: readonly Pick<ExerciseRow, "day" | "startTs" | "endTs" | "type">[], minMin: number): Map<string, Sessions> {
  const out = new Map<string, Sessions>();
  for (const e of exs) {
    const d = out.get(e.day) ?? { strength: 0, runs: 0, workouts: 0 };
    if (RESISTANCE_TYPES.test(e.type)) d.strength++;
    if (e.endTs - e.startTs >= minMin * 60) {
      d.workouts++;
      if (activityKind(e.type) === "run") d.runs++;
    }
    out.set(e.day, d);
  }
  return out;
}

/**
 * The stored days as the plan's inputs, oldest first. Zone minutes are the Pulse engine's zones (% of max HR): zones 1-3
 * and 4-5, every minute once on any day with HR. Sleep is the night ending that morning, credited as the debt ledger does.
 */
export function planDays(rows: Map<string, DayRow>, exs: readonly ExerciseRow[], minSessionMin = MIN_SESSION.default): PlanDay[] {
  const sessions = sessionsByDay(exs, minSessionMin);
  return [...rows.values()].map((r) => {
    const z = r.s1 && r.s1.hrCount > 0 && r.s1.zoneSeconds.length >= 5 ? r.s1.zoneSeconds : null;
    const main = r.sleep?.main ?? null;
    const need = nightNeedMin(r.sleep);
    const s = sessions.get(r.day);
    return {
      day: r.day,
      zone13Min: z ? (z[0] + z[1] + z[2]) / 60 : null,
      zone45Min: z ? (z[3] + z[4]) / 60 : null,
      strengthSessions: s?.strength ?? 0,
      runSessions: s?.runs ?? 0,
      workoutSessions: s?.workouts ?? 0,
      steps: r.metrics?.steps ?? null,
      consistency: r.sleep?.consistency ?? null,
      sleptMin: main ? (r.sleep?.creditedMin ?? main.asleepMin) : null,
      needMin: main && finite(need) && need > 0 ? need : null,
    };
  });
}

/** The week holding `day`, against the person's own plan. */
export async function getWeeklyPlan(day: string, ctx: QueryCtx): Promise<WeeklyPlanVM> {
  const today = todayOf(ctx);
  const [monday] = weekOf(day);
  const from = addDays(monday, -7 * (HISTORY_WEEKS - 1));
  const [plan, rows, exs] = await Promise.all([getPlan(ctx.db, ctx.userId), loadDays(ctx, from, day), exercisesBetween(ctx, from, day)]);
  const keys = PLAN_KEYS.filter((k) => plan.enabled[k]);
  return { ...weeklyPlan(planDays(rows, exs, plan.minSessionMin), plan.targets, keys, day, day === today), isCurrentWeek: weekOf(today)[0] === monday };
}
