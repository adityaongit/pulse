// Activity Cost (what each kind of workout costs next-morning Recovery, src/core/algorithms/activityCost.ts) and detected
// activities, for the Activities and Activity screens and the coach. The wording lives here so every surface says the same.
import { and, eq, sql } from "drizzle-orm";
import { activityCost, activityCostConfig, barelyMoves } from "@/core/algorithms/activityCost";
import type { DetectedActivity, DetectedKind } from "@/core/algorithms/autoWorkout";
import { formatValue } from "@/lib/format";
import { dailyScores, exercises } from "../db/schema";
import { ACTIVITY_NAME, activityKind, ms, type QueryCtx } from "./common";
import type { ActivityCostEntry, ActivityCostVM, ActivityKind, DetectedItem } from "./types";

/** Every kind's Activity Cost over all history, measured kinds first. */
export async function getActivityCost(ctx: QueryCtx): Promise<ActivityCostVM> {
  const [workouts, scores] = await Promise.all([
    ctx.db.select({ day: exercises.day, type: exercises.type }).from(exercises).where(eq(exercises.userId, ctx.userId)),
    ctx.db
      .select({ day: dailyScores.day, value: sql<number>`(${dailyScores.recovery}->>'value')::float8` })
      .from(dailyScores)
      .where(and(eq(dailyScores.userId, ctx.userId), sql`${dailyScores.recovery}->>'value' is not null`)),
  ]);
  const daysByKind = new Map<ActivityKind, Set<string>>();
  for (const e of workouts) {
    const kind = activityKind(e.type);
    daysByKind.set(kind, (daysByKind.get(kind) ?? new Set()).add(e.day));
  }
  const r = activityCost(daysByKind, new Map(scores.map((s) => [s.day, Number(s.value)])));
  return {
    baseline: r.baseline,
    baselineKind: r.baselineKind,
    minSessions: activityCostConfig.minSessions,
    items: r.items.map((i) => ({ ...i, name: ACTIVITY_NAME[i.kind] })),
  };
}

const KIND_NOUN: Record<ActivityKind, string> = { run: "run", ride: "ride", walk: "walk", strength: "strength session", workout: "workout" };
const GERUND: Record<ActivityKind, string> = { run: "running", ride: "cycling", walk: "walking", strength: "strength training", workout: "a workout" };
const AGAINST: Record<ActivityCostVM["baselineKind"], string> = { rest: "your rest days", all: "your average" };
/** "4 runs", "1 strength session". */
const kindCount = (kind: ActivityKind, n: number) => `${n} ${KIND_NOUN[kind]}${n === 1 ? "" : "s"}`;

/** "−8%", "+3%": the change in next-morning Recovery; null when not measured. */
export const costValue = (e: ActivityCostEntry) => (e.reason === null ? `${formatValue("signedInt", e.change)}%` : null);

/** Which way the change goes, for its mark: a cost, a lift, or barely any. */
export const costTone = (e: ActivityCostEntry): "cost" | "lift" | "flat" => (e.reason !== null || barelyMoves(e.change) ? "flat" : e.change < 0 ? "cost" : "lift");

/** The bounce-back, or what the change means when there is nothing to bounce back from. */
export function bounceText(e: ActivityCostEntry): string {
  if (e.reason !== null) return "Not enough data yet";
  if (barelyMoves(e.change)) return "Barely moves next-morning Recovery";
  if (e.change > 0) return "Higher Recovery the next morning";
  if (e.daysToBaseline === null) return "Not back to baseline within a week";
  return e.daysToBaseline === 1 ? "Back to baseline the next morning" : `Back to baseline in about ${e.daysToBaseline} days`;
}

/** The row caption: the bounce-back and how many workouts it rests on, or how many more it needs. */
export const costCaption = (e: ActivityCostEntry, minSessions: number) =>
  e.reason !== null
    ? `Not enough data yet: ${e.sessions} of ${kindCount(e.kind, minSessions)}`
    : `${bounceText(e)} · ${kindCount(e.kind, e.sessions)}${e.confidence === "building" ? ", early estimate" : ""}`;

/** One plain sentence for the Activity screen and the coach. */
export function costSentence(e: ActivityCostEntry, vm: Pick<ActivityCostVM, "baselineKind" | "minSessions">): string {
  if (e.reason !== null) return `Pulse needs ${kindCount(e.kind, vm.minSessions)} with a Recovery the next morning to measure what they cost you; it has ${e.sessions} so far.`;
  const [after, base] = [`After ${GERUND[e.kind]}, your`, AGAINST[vm.baselineKind]];
  if (barelyMoves(e.change)) return `${after} next-morning Recovery is about the same as on ${base}.`;
  const by = `${after} Recovery the next morning averages ${Math.round(Math.abs(e.change))}% ${e.change > 0 ? "above" : "below"} ${base}`;
  if (e.change > 0) return `${by}.`;
  if (e.daysToBaseline === null) return `${by} and is still lower a week later.`;
  return e.daysToBaseline === 1 ? `${by}, close enough to count as recovered.` : `${by} and takes about ${e.daysToBaseline} days to come back.`;
}

/** What the costs are measured against, and the caveat. */
export const costNote = (vm: Pick<ActivityCostVM, "baseline" | "baselineKind">) =>
  `${vm.baseline === null ? "" : `Measured against ${AGAINST[vm.baselineKind]} (${Math.round(vm.baseline)}%). `}Averages over your history, not proof of cause.`;

/** The coach's digest (get_activities): each kind's change in Recovery points and its bounce-back, or why it isn't measured. */
export function costDigest(vm: ActivityCostVM) {
  return {
    unit: "Recovery points (%)",
    baseline: vm.baseline === null ? null : Math.round(vm.baseline),
    baselineIs: vm.baselineKind === "rest" ? "average Recovery after rest days" : "average Recovery on all days",
    kinds: vm.items.map((e) =>
      e.reason === null
        ? { activity: e.name, workoutsMeasured: e.sessions, nextMorningChange: Math.round(e.change), daysToBaseline: e.daysToBaseline, confidence: e.confidence, summary: costSentence(e, vm), reason: null }
        : { activity: e.name, workoutsMeasured: e.sessions, needed: vm.minSessions, reason: e.reason },
    ),
  };
}

const DETECTED_LABEL: Record<DetectedKind, string> = { walk: "Walking", run: "Running", cardio: "Other cardio" };

/** A stored detected window as the screens show it. */
export const detectedItem = (d: DetectedActivity): DetectedItem => ({ kind: d.kind, label: DETECTED_LABEL[d.kind], start: ms(d.start), end: ms(d.end), avgHr: d.avgHr, steps: d.steps });
