import { PULSE_SOURCE, sameExercise } from "../exercises";
import { and, eq } from "drizzle-orm";
import { zoneShareRanges } from "@/core/algorithms/zoneTypical";
import { exercises } from "../db/schema";
import { readSamples } from "../samples";
import { addDays } from "../time";
import {
  activityKind,
  activityName,
  distanceOf,
  exercisesBetween,
  type ExerciseRow,
  hrReason,
  loadDays,
  loadSeries,
  maybe,
  meanSd,
  ms,
  none,
  ok,
  type QueryCtx,
  todayOf,
  activityStrainOf,
} from "./common";
import { getActivityCost } from "./activityCost";
import { trainingEffectVM } from "./training";
import { hrChartOf, zoneNote, zoneRows } from "./strain";
import type { Metric } from "@/lib/reasons";
import type { ActivityVM, KeyStat, ZoneRow } from "./types";

/** Activity `/activity/[id]` (spec §7.4); null for an unknown id. */
export async function getActivity(id: string, ctx: QueryCtx): Promise<ActivityVM | null> {
  const x = exercises;
  const [stored] = await ctx.db
    .select({ id: x.id, day: x.day, startTs: x.startTs, endTs: x.endTs, type: x.type, name: x.name, calories: x.calories, distanceM: x.distanceM, source: x.source })
    .from(x)
    .where(and(eq(x.userId, ctx.userId), eq(x.id, id)));
  if (!stored) return null;
  // Every workout up to this day: "longest of the last 10" can reach past the 30 days the averages use.
  const all = await exercisesBetween(ctx, "1970-01-01", stored.day);
  const recentFrom = addDays(stored.day, -30);
  const recent = all.filter((x) => x.day >= recentFrom);
  const e = [...recent].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0).find((candidate) => sameExercise(candidate, stored)) ?? stored;
  id = e.id;
  const kind = activityKind(e.type);
  // Steps inside the workout for the kinds that walk or run (activity-running-detail-top), and the same for earlier ones of that kind.
  const stepping = kind === "run" || kind === "walk";
  const [rows, series, costs, next] = await Promise.all([
    loadDays(ctx, addDays(e.day, -30), e.day),
    loadSeries(ctx, e.day, "hr"),
    getActivityCost(ctx),
    loadDays(ctx, addDays(e.day, 1), addDays(e.day, 1)),
  ]);
  const { items: costItems, ...costVm } = costs;
  const cost = costItems.find((i) => i.kind === kind);
  const row = rows.get(e.day);
  const a = row?.activities.find((x) => x.id === id);
  const reason = a && a.hrCount > 0 ? "insufficient_hr_data" : hrReason(row?.s1 ?? null);

  // 30-day averages over the same activity kind, before this one.
  const same = recent.filter((x) => x.id !== id && x.startTs < e.startTs && activityKind(x.type) === kind);
  const statOf = (x: ExerciseRow) => rows.get(x.day)?.activities.find((y) => y.id === x.id);
  const steps = stepping ? await readSamples(ctx.db, "steps", ctx.userId, Math.min(e.startTs, ...same.map((x) => x.startTs)), e.endTs) : [];
  const stepsIn = (x: { startTs: number; endTs: number }) => steps.reduce((s, m) => (m.ts >= x.startTs && m.ts < x.endTs ? s + m.v : s), 0);
  const strainOf = (x: ExerciseRow) => {
    return activityStrainOf(statOf(x));
  };
  const tile = (key: string, label: string, v: number | null | undefined, unit: string | undefined, prior: (number | null | undefined)[], r = reason): KeyStat => {
    const { mean, sd } = meanSd(prior);
    return { key, label, metric: maybe(v, r), ...(unit && { unit }), average: mean, ...(sd !== undefined && { sd }), direction: "neutral" };
  };
  const durationMin = (x: ExerciseRow) => (x.endTs - x.startTs) / 60;
  // Distance for the kinds that travel (pace for runs and walks), before the heart-rate tiles (spec §11 EX3).
  const here = distanceOf(e);
  const travels = kind === "run" || kind === "walk" || kind === "ride";
  const distance = travels
    ? [
        { ...tile("distance", "Distance", here.distanceKm, "km", same.map((x) => distanceOf(x).distanceKm), "no_data"), format: "decimal2" as const },
        ...(kind === "ride" ? [] : [{ ...tile("pace", "Pace", here.paceS, "/km", same.map((x) => distanceOf(x).paceS), "no_data"), format: "pace" as const }]),
      ]
    : [];
  // The reference app's order (activity-weightlifting-key-stats): calories, heart rate, then duration; distance and pace after.
  const stats = [
    tile("calories", "Calories", e.calories, "kcal", same.map((x) => x.calories), "no_data"),
    tile("avgHr", "Average heart rate", a?.avgHr, "bpm", same.map((x) => statOf(x)?.avgHr)),
    tile("maxHr", "Max heart rate", a?.maxHr, "bpm", same.map((x) => statOf(x)?.maxHr)),
    tile("duration", "Duration", durationMin(e), "min", same.map(durationMin), "no_data"),
    ...distance,
  ];
  const ownSteps = stepping ? stepsIn(e) : 0;

  const hrr60 = a?.engine?.hrr?.drop;
  const hrr: ActivityVM["hrr"] =
    hrr60 == null
      ? none("insufficient_hr_data")
      : ok(hrr60 >= 20 ? { value: hrr60, tone: "optimal", label: "Good" } : hrr60 >= 12 ? { value: hrr60, tone: "neutral", label: "Typical" } : { value: hrr60, tone: "warning", label: "Low" });

  return {
    id,
    day: e.day,
    name: activityName(e),
    kind,
    own: e.source === PULSE_SOURCE,
    start: ms(e.startTs),
    end: ms(e.endTs),
    strain: activityStrainOf(a) != null ? ok(activityStrainOf(a)!) : none(reason),
    strainAverage: meanSd(same.map(strainOf)).mean,
    steps: ownSteps > 0 ? { value: ownSteps, average: meanSd(same.map(stepsIn).filter((n) => n > 0)).mean } : null,
    // No source estimates muscular load yet: the split stays empty and its bar hidden (FEATURES.muscularLoad).
    split: null,
    stats,
    bests: travels ? bestsOf(e, all) : null,
    insight: a && a.hrCount > 0 ? zoneInsight(a.zoneSeconds) : null,
    hr: hrChartOf(ctx, row, e.day, e.day === todayOf(ctx), series, recent.filter((y) => y.id === id), e.startTs - 600, e.endTs + 600),
    zones: a ? withTypical(zoneRows(row, a.zoneSeconds, a.zoneBelowSeconds), same.flatMap((x) => { const s = statOf(x); return s ? [[...s.zoneSeconds, s.zoneBelowSeconds ?? 0]] : []; })) : none(reason),
    maxHr: row?.s1?.maxHr ?? ctx.profile.maxHr,
    zoneNote: zoneNote(row, ctx),
    hrr,
    trainingEffect: trainingEffectVM(row?.training, id),
    cost: cost ? { ...costVm, item: cost, nextMorning: next.get(addDays(e.day, 1))?.recovery?.value ?? null } : null,
  };
}

const BEST_OF = 10;

/**
 * What this session beats among the last `BEST_OF` earlier ones of its kind: the longest distance
 * and, for runs and walks, the fastest pace. Null until there are 3 earlier ones with a distance, or with no best.
 */
export function bestsOf(e: ExerciseRow, all: readonly ExerciseRow[]): ActivityVM["bests"] {
  const kind = activityKind(e.type);
  const here = distanceOf(e);
  if (here.distanceKm === null) return null;
  const earlier = all
    .filter((x) => x.id !== e.id && x.startTs < e.startTs && activityKind(x.type) === kind && distanceOf(x).distanceKm !== null)
    .sort((a, b) => b.startTs - a.startTs)
    .slice(0, BEST_OF);
  if (earlier.length < 3) return null;
  const longest = earlier.every((x) => distanceOf(x).distanceKm! < here.distanceKm!);
  const fastest = here.paceS !== null && earlier.every((x) => (distanceOf(x).paceS ?? Infinity) > here.paceS!);
  return longest || fastest ? { longest, fastest, of: earlier.length } : null;
}

/**
 * Adds each zone's typical range (docs/algorithms/zone-typical-range.md) over earlier activities of the same kind
 * (`prior`: seconds per zone in the rows' order, one array per activity). Too few activities leave the rows as they are.
 */
export function withTypical(m: Metric<ZoneRow[]>, prior: number[][]): Metric<ZoneRow[]> {
  const rows = m.value;
  const ranges = rows && zoneShareRanges(prior, rows.length);
  if (!rows || !ranges) return m;
  return { ...m, value: rows.map((z, i) => ({ ...z, typical: ranges[i] })) };
}

/** Seconds per zone, Zone 1 to Zone 5 (Zone 0 is not counted). */
function zoneInsight(seconds: number[]): string | null {
  const min = seconds.map((s) => Math.round(s / 60));
  const hard = min[3] + min[4];
  if (hard >= 10) return `You spent ${hard} minutes in zones 4 and 5, hard work that builds speed and power.`;
  if (min[2] >= 10) return `You spent ${min[2]} minutes in zone 3, steady aerobic work that builds your base.`;
  if (min[0] + min[1] >= 10) return `You spent ${min[0] + min[1]} minutes in zones 1 and 2, easy movement that helps you recover.`;
  return null;
}
