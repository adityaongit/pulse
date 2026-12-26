/** Conservative matching for duplicate source records; originals remain stored for reconciliation. */
import { STRENGTH_TYPES } from "@/core/algorithms/healthspan";
import type { ActivityKind } from "./queries/types";

/** `exercises.source` of a workout made in Pulse. Google never held it, so no sync or account switch may remove it. */
export const PULSE_SOURCE = "pulse";

type Exercise = { id: string; day: string; type: string; startTs: number; endTs: number; distanceM: number | null; source: string };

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
  return a.day === b.day && a.type === b.type
    && Math.min(a.endTs - a.startTs, b.endTs - b.startTs) >= 300
    && Math.abs(a.startTs - b.startTs) <= 30 && Math.abs(a.endTs - b.endTs) <= 30
    && a.distanceM !== null && b.distanceM !== null && a.distanceM > 0 && b.distanceM > 0
    && Math.abs(a.distanceM - b.distanceM) <= Math.max(10, Math.min(a.distanceM, b.distanceM) * 0.01);
}

const byId = (a: Exercise, b: Exercise) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const pulseLast = (a: Exercise, b: Exercise) => Number(a.source === PULSE_SOURCE) - Number(b.source === PULSE_SOURCE);

/** Stable ID selection avoids changing the retained workout when Google's page order changes; a synced row wins over Pulse's own. */
export function uniqueExercises<T extends Exercise>(rows: T[]): T[] {
  const kept: T[] = [];
  for (const row of [...rows].sort((a, b) => pulseLast(a, b) || byId(a, b))) {
    if (!kept.some((other) => sameExercise(row, other))) kept.push(row);
  }
  return kept.sort((a, b) => a.startTs - b.startTs || byId(a, b));
}
