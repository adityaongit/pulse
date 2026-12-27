// Daily goals (Fitbit-style): the targets a person sets, which goals are on and their limits, and reading a typed or
// stored one. Pure, for the server and the browser; src/server/queries/goals.ts scores a day against them.
import type { FormatKey } from "@/lib/format";
import { metricHref } from "@/lib/url";

export const GOAL_KEYS = ["steps", "distance", "floors", "azm", "active_minutes", "active_calories", "water", "sleep"] as const;
export type GoalKey = (typeof GOAL_KEYS)[number];
/** Every goal has a number but sleep, which follows Pulse's sleep need for the night. `azmWeek`: Active Zone Minutes a week. */
export type TargetKey = Exclude<GoalKey, "sleep"> | "azmWeek";
export type Goals = { targets: Record<TargetKey, number>; enabled: Record<GoalKey, boolean> };

/** `partialToday`: accrues through the day, so today's value is a running total. */
export type GoalMeta = { label: string; short: string; unit?: string; format: FormatKey; partialToday: boolean; href: string };
export const GOAL_META: Record<GoalKey, GoalMeta> = {
  steps: { label: "Steps", short: "Steps", format: "grouped", partialToday: true, href: metricHref("steps") },
  distance: { label: "Distance", short: "Distance", unit: "km", format: "decimal2", partialToday: true, href: metricHref("distance") },
  floors: { label: "Floors", short: "Floors", format: "grouped", partialToday: true, href: metricHref("floors") },
  azm: { label: "Active Zone Minutes", short: "Zone min", format: "duration", partialToday: true, href: metricHref("azm") },
  active_minutes: { label: "Active minutes", short: "Active", format: "duration", partialToday: true, href: metricHref("active_minutes") },
  active_calories: { label: "Active calories", short: "Calories", unit: "kcal", format: "grouped", partialToday: true, href: metricHref("active_calories") },
  water: { label: "Water", short: "Water", unit: "ml", format: "grouped", partialToday: true, href: metricHref("water") },
  sleep: { label: "Sleep", short: "Sleep", format: "duration", partialToday: false, href: "/sleep" },
};

/**
 * Fitbit's defaults: 10,000 steps, 8 km, 10 floors, 22 Active Zone Minutes a day (150 a week), 30 active minutes and
 * 2,000 ml of water; active calories off (Fitbit sets a total-burn goal instead); sleep follows Pulse's own need.
 */
export const DEFAULT_GOALS: Goals = {
  targets: { steps: 10_000, distance: 8, floors: 10, azm: 22, azmWeek: 150, active_minutes: 30, active_calories: 500, water: 2000 },
  enabled: { steps: true, distance: true, floors: true, azm: true, active_minutes: true, active_calories: false, water: true, sleep: true },
};

/** `decimals`: places the field keeps (0: whole numbers). */
export type Limit = { min: number; max: number; decimals: number; unit: string };
export const TARGET_LIMITS: Record<TargetKey, Limit> = {
  steps: { min: 1000, max: 50_000, decimals: 0, unit: "steps" },
  distance: { min: 1, max: 100, decimals: 1, unit: "km" },
  floors: { min: 1, max: 200, decimals: 0, unit: "floors" },
  azm: { min: 1, max: 600, decimals: 0, unit: "min" },
  azmWeek: { min: 10, max: 3000, decimals: 0, unit: "min" },
  active_minutes: { min: 5, max: 600, decimals: 0, unit: "min" },
  active_calories: { min: 50, max: 5000, decimals: 0, unit: "kcal" },
  water: { min: 250, max: 10_000, decimals: 0, unit: "ml" },
};

const TARGET_KEYS = Object.keys(DEFAULT_GOALS.targets) as TargetKey[];
const num = (v: number) => v.toLocaleString("en-US");

/** Null when `value` is allowed, else why not ("Between 1,000 and 50,000"). */
export function limitError(l: Limit, value: number): string | null {
  if (!Number.isFinite(value)) return "Enter a number";
  if (l.decimals === 0 && !Number.isInteger(value)) return "Whole numbers only";
  return value < l.min || value > l.max ? `Between ${num(l.min)} and ${num(l.max)}` : null;
}

/** A field's text as a number inside `l`, or the error to show. "8,5" is 8.5 and "10,000" is 10000. */
export function parseNumber(l: Limit, text: string): { value: number; error: null } | { value: null; error: string } {
  const t = text.trim().replace(/[,\s](?=\d{3}\b)/g, "").replace(",", ".");
  const value = /^\d+(\.\d+)?$/.test(t) ? Number(Number(t).toFixed(l.decimals || 3)) : NaN;
  const error = limitError(l, value);
  return error ? { value: null, error } : { value, error: null };
}

/** Whatever is stored or sent → goals; anything missing or out of range falls back to the default. */
export function parseGoals(raw: unknown): Goals {
  const o = (raw && typeof raw === "object" ? raw : {}) as { targets?: Record<string, unknown> | null; enabled?: Record<string, unknown> | null };
  const targets = { ...DEFAULT_GOALS.targets };
  for (const k of TARGET_KEYS) {
    const t = o.targets?.[k];
    if (typeof t === "number" && limitError(TARGET_LIMITS[k], t) === null) targets[k] = t;
  }
  const enabled = { ...DEFAULT_GOALS.enabled };
  for (const k of GOAL_KEYS) {
    const e = o.enabled?.[k];
    if (typeof e === "boolean") enabled[k] = e;
  }
  return { targets, enabled };
}

export const isDefaultGoals = (g: Goals) => JSON.stringify(g) === JSON.stringify(DEFAULT_GOALS);
/** `goals` with one goal switched on or off. */
export const withGoal = (goals: Goals, key: GoalKey, on: boolean): Goals => ({ ...goals, enabled: { ...goals.enabled, [key]: on } });
/** `goals` with one target changed; the caller has validated it. */
export const withTarget = (goals: Goals, key: TargetKey, value: number): Goals => ({ ...goals, targets: { ...goals.targets, [key]: value } });
