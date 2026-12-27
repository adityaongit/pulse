// Nutrition `/nutrition`: today's calories and macros against the person's targets, their 7- and 30-day averages, 30
// days of daily protein and calories, and calories in against calories out. Every number counts food as the Journal's
// log does: Google's roll-up plus what Pulse logged since that sync (src/server/log.ts totalsBetween).
import { and, desc, eq, gte, isNotNull, lte } from "drizzle-orm";
import { BURN_DAYS, MACROS, resolveTargets, zoneOf, type BalanceZone, type CustomTargets, type Macro, type TargetBasis, type Targets } from "@/lib/nutrition";
import type { LogData } from "@/lib/log";
import { dailyMetrics, loggedEntries } from "../db/schema";
import { totalsBetween, type DayTotals } from "../log";
import { getCustomTargets } from "../targets";
import { addDays } from "../time";
import { type QueryCtx, todayOf } from "./common";

export type Totals = Record<Macro, number | null>;
/** Daily averages over the days that have each nutrient, and how many days had food logged out of `span`. */
export type Averages = Totals & { days: number; span: number };
/** One day of the calories in vs. out chart; a side with no data is null. */
export type BalanceDay = { day: string; kcalIn: number | null; kcalOut: number | null; zone: BalanceZone | null };

export type NutritionVM = {
  today: string;
  /** Today so far. */
  totals: Totals;
  targets: Targets;
  /** The 7 and 30 days before today: today is still running, so it never counts in an average. */
  week: Averages;
  month: Averages;
  /** 30 days ending today, oldest first. */
  history: { day: string; kcal: number | null; protein: number | null }[];
  /** The 7 days ending today, oldest first, each day's intake in its zone against the calorie target. */
  balance: BalanceDay[];
};

/** Each macro's mean over the days that have it; `days` counts the days with calories (food logged). */
export function averagesOf(rows: DayTotals[]): Averages {
  const mean = (m: Macro) => {
    const xs = rows.map((r) => r[m]).filter((v) => v !== null);
    return xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null;
  };
  return { kcal: mean("kcal"), protein: mean("protein"), carbs: mean("carbs"), fat: mean("fat"), days: rows.filter((r) => r.kcal !== null).length, span: rows.length };
}

/** The latest weight on or before `day`; one logged in Pulse reaches daily_metrics only with the next sync. */
async function latestWeight({ db, userId }: QueryCtx, day: string): Promise<number | null> {
  const m = dailyMetrics;
  const e = loggedEntries;
  const [[synced], [logged]] = await Promise.all([
    db.select({ day: m.day, kg: m.weightKg }).from(m).where(and(eq(m.userId, userId), lte(m.day, day), isNotNull(m.weightKg))).orderBy(desc(m.day)).limit(1),
    db.select({ day: e.day, data: e.data }).from(e).where(and(eq(e.userId, userId), eq(e.type, "weight"), lte(e.day, day))).orderBy(desc(e.ts)).limit(1),
  ]);
  if (logged && (!synced || logged.day >= synced.day)) return (logged.data as LogData["weight"]).kg;
  return synced?.kg ?? null;
}

/** Calories burned per day in [from, to]; a day without any is absent. */
async function burnedBetween({ db, userId }: QueryCtx, from: string, to: string) {
  const m = dailyMetrics;
  const rows = await db.select({ day: m.day, kcal: m.calories }).from(m).where(and(eq(m.userId, userId), gte(m.day, from), lte(m.day, to)));
  return new Map(rows.map((r) => [r.day, r.kcal]));
}

/** The person's own nutrition targets and what Pulse's suggestions are worked out from (Settings shows both). */
export async function getTargetInputs(ctx: QueryCtx): Promise<{ custom: CustomTargets; basis: TargetBasis; burned: Map<string, number | null> }> {
  const today = todayOf(ctx);
  const [custom, weightKg, burned] = await Promise.all([getCustomTargets(ctx.db, ctx.userId), latestWeight(ctx, today), burnedBetween(ctx, addDays(today, -BURN_DAYS), today)]);
  const before = Array.from({ length: BURN_DAYS }, (_, k) => burned.get(addDays(today, k - BURN_DAYS)) ?? null);
  return { custom, basis: { weightKg, heightCm: ctx.profile.heightCm, burned: before }, burned };
}

export async function getNutrition(ctx: QueryCtx): Promise<NutritionVM> {
  const today = todayOf(ctx);
  const [{ custom, basis, burned }, rows] = await Promise.all([getTargetInputs(ctx), totalsBetween(ctx.db, ctx.userId, addDays(today, -30), today)]);
  const now = rows[30];
  const targets = resolveTargets(custom, basis);
  return {
    today,
    totals: Object.fromEntries(MACROS.map((m) => [m, now[m]])) as Totals,
    targets,
    week: averagesOf(rows.slice(23, 30)),
    month: averagesOf(rows.slice(0, 30)),
    history: rows.slice(1).map(({ day, kcal, protein }) => ({ day, kcal, protein })),
    balance: rows.slice(24).map(({ day, kcal }) => ({ day, kcalIn: kcal, kcalOut: burned.get(day) ?? null, zone: kcal === null ? null : zoneOf(kcal, targets.kcal.value) })),
  };
}
