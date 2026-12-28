/** Conservative matching for duplicate source records; originals remain stored for reconciliation. */
import { STRENGTH_TYPES } from "@/core/algorithms/healthspan";
import type { ActivityKind } from "./queries/types";

/** `exercises.source` of a workout made in Pulse. Google never held it, so no sync or account switch may remove it. */
export const PULSE_SOURCE = "pulse";

type Exercise = { id: string; day: string; type: string; startTs: number; endTs: number; distanceM: number | null; source: string; name?: string | null };

/** Between platforms, as in Pulse Mobile (exerciseDedup.ts): the share of the shorter copy both cover. A manual log rounds its start and end. */
const MIN_OVERLAP = 0.7;
/** A session much shorter than the other is not its copy: a drill inside a longer workout stays separate. */
const MIN_LENGTH_RATIO = 0.25;
/** Types that name no sport, so they can be a copy of any. */
const NO_SPORT = /^(OTHER(_WORKOUT)?|WORKOUT|(EXERCISE_TYPE_)?UNSPECIFIED)$/;

export function activityKind(type: string): ActivityKind {
  if (/RUN/.test(type)) return "run";
  if (/BIK|CYCL|RIDE/.test(type)) return "ride";
  if (/WALK|HIK/.test(type)) return "walk";
  if (STRENGTH_TYPES.test(type)) return "strength";
  return "workout";
}

/** Whether two spans share more than half of the longer one. */
export const mostlyOverlap = (a: { startTs: number; endTs: number }, b: { startTs: number; endTs: number }) =>
  Math.min(a.endTs, b.endTs) - Math.max(a.startTs, b.startTs) > Math.max(a.endTs - a.startTs, b.endTs - b.startTs) / 2;

/** The same type, or the same kind when the kind names a sport ("workout" is every other one). */
const sameSport = (a: string, b: string) => a === b || (activityKind(a) !== "workout" && activityKind(a) === activityKind(b));

export function sameExercise(a: Exercise, b: Exercise): boolean {
  if (a.id === b.id) return true;
  // Made in Pulse and synced too: the times come from a person or a timer, so they agree only roughly.
  if ((a.source === PULSE_SOURCE) !== (b.source === PULSE_SOURCE)) return a.day === b.day && sameSport(a.type, b.type) && mostlyOverlap(a, b);
  if (a.day !== b.day || a.source === PULSE_SOURCE) return false;
  const [shorter, longer] = [a.endTs - a.startTs, b.endTs - b.startTs].sort((x, y) => x - y);
  // One workout that reached Google from two platforms (the band's, and an app's through Health Connect).
  if (a.source !== b.source) {
    return shorter >= 120 && shorter / longer >= MIN_LENGTH_RATIO
      && (sameSport(a.type, b.type) || NO_SPORT.test(a.type) || NO_SPORT.test(b.type))
      && (Math.min(a.endTs, b.endTs) - Math.max(a.startTs, b.startTs)) / shorter >= MIN_OVERLAP;
  }
  // One platform holding it twice: both ends agree, and so does the distance where both have one (strength has none).
  return a.type === b.type && shorter >= 300
    && Math.abs(a.startTs - b.startTs) <= 30 && Math.abs(a.endTs - b.endTs) <= 30
    && (!a.distanceM || !b.distanceM || Math.abs(a.distanceM - b.distanceM) <= Math.max(10, Math.min(a.distanceM, b.distanceM) * 0.01));
}

const byId = (a: Exercise, b: Exercise) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const pulseLast = (a: Exercise, b: Exercise) => Number(a.source === PULSE_SOURCE) - Number(b.source === PULSE_SOURCE);

const minutes = (e: Exercise) => Math.round((e.endTs - e.startTs) / 60);
/** The longest copy in whole minutes, so the day keeps its workout time, then one with a name. */
const fullest = (a: Exercise, b: Exercise) => minutes(b) - minutes(a) || Number(!!b.name?.trim()) - Number(!!a.name?.trim());

/** A synced row wins over Pulse's own; the ID settles ties, so Google's page order never changes the retained workout. */
export function uniqueExercises<T extends Exercise>(rows: T[]): T[] {
  const kept: T[] = [];
  for (const row of [...rows].sort((a, b) => pulseLast(a, b) || fullest(a, b) || byId(a, b))) {
    if (!kept.some((other) => sameExercise(row, other))) kept.push(row);
  }
  return kept.sort((a, b) => a.startTs - b.startTs || byId(a, b));
}
