// Daily nutrition targets (calories, protein, carbs, fat) and the day's calorie balance. Each target is the person's own
// number when they set one (Settings › Goals & zones › Nutrition targets), else Pulse's suggestion from their own data:
//  - protein: 1.6 g per kg of their latest weight (the point past which more protein stopped adding lean mass in
//    resistance-trained adults, Morton et al. 2018, Br J Sports Med); with no weight reading, the same per kg of a
//    healthy weight for their height (BMI 22); with neither, 100 g;
//  - calories: what they burned a day, on average, over the 14 days before today (their maintenance), with at least
//    3 days of it; else the 2,000 kcal food labels use;
//  - fat: 30 % of the calories (inside the 20-35 % the dietary guidelines give);
//  - carbs: the calories left after protein and fat.
// Pure, for the server and the browser: Settings works the grey suggestions out as the person types.
import type { DataColor } from "@/lib/bands";
import { limitError, parseNumber, type Limit } from "@/lib/goals";

export const MACROS = ["kcal", "protein", "carbs", "fat"] as const;
export type Macro = (typeof MACROS)[number];
export const MACRO_LABEL: Record<Macro, string> = { kcal: "Calories", protein: "Protein", carbs: "Carbs", fat: "Fat" };

/** The person's own targets; null follows Pulse's suggestion. */
export type CustomTargets = Record<Macro, number | null>;
export const NO_CUSTOM: CustomTargets = { kcal: null, protein: null, carbs: null, fat: null };

const PROTEIN_G_PER_KG = 1.6;
const REFERENCE_BMI = 22;
export const DEFAULT_PROTEIN_G = 100;
export const DEFAULT_KCAL = 2000;
const FAT_SHARE = 0.3;
/** Days of calories burned the calorie suggestion averages, and how many it needs. */
export const BURN_DAYS = 14;
const MIN_BURN_DAYS = 3;

export const MACRO_LIMITS: Record<Macro, Limit> = {
  kcal: { min: 800, max: 8000, decimals: 0, unit: "kcal" },
  protein: { min: 10, max: 400, decimals: 0, unit: "g" },
  carbs: { min: 5, max: 1000, decimals: 0, unit: "g" },
  fat: { min: 5, max: 400, decimals: 0, unit: "g" },
};

/** One resolved target: its value, whether it is the person's own, and where it comes from in a few words. */
export type Target = { value: number; custom: boolean; basis: string };
export type Targets = Record<Macro, Target>;
/** What the suggestions are worked out from. `burned`: calories a day, oldest first, the days before today. */
export type TargetBasis = { weightKg: number | null; heightCm: number | null; burned: (number | null)[] };

/** 1.6 g per kg of the latest weight, else of a healthy weight for the height, else 100 g. */
export function proteinTarget(weightKg: number | null, heightCm: number | null): Target {
  if (weightKg !== null && weightKg >= 20 && weightKg <= 300)
    return { value: Math.round(weightKg * PROTEIN_G_PER_KG), custom: false, basis: `${PROTEIN_G_PER_KG} g per kg at ${weightKg.toFixed(1)} kg` };
  if (heightCm !== null && heightCm >= 100 && heightCm <= 250) {
    const kg = REFERENCE_BMI * (heightCm / 100) ** 2;
    return { value: Math.round(kg * PROTEIN_G_PER_KG), custom: false, basis: `${PROTEIN_G_PER_KG} g per kg of a healthy weight for ${Math.round(heightCm)} cm (${Math.round(kg)} kg). Log your weight to use yours.` };
  }
  return { value: DEFAULT_PROTEIN_G, custom: false, basis: `A typical adult target. Log your weight for yours: ${PROTEIN_G_PER_KG} g per kg.` };
}

/** The average burn over the last 14 days, to the nearest 50, else 2,000. A day the band was barely worn reads far lower and is left out. */
export function calorieTarget(burned: (number | null)[]): Target {
  const days = burned.slice(-BURN_DAYS).filter((v): v is number => v !== null && v >= 800 && v <= 8000);
  if (days.length < MIN_BURN_DAYS) return { value: DEFAULT_KCAL, custom: false, basis: "The usual food-label reference, until Pulse has a few days of your calories burned" };
  const mean = days.reduce((a, b) => a + b, 0) / days.length;
  return { value: Math.min(5000, Math.max(1200, Math.round(mean / 50) * 50)), custom: false, basis: `What you burned a day, on average, over ${days.length} days` };
}

/** Every target: the person's own where set, else the suggestions (fat and carbs follow the calories and protein). */
export function resolveTargets(custom: CustomTargets, input: TargetBasis): Targets {
  const own = (k: Macro): Target | null => (custom[k] !== null ? { value: custom[k], custom: true, basis: "Your target" } : null);
  const kcal = own("kcal") ?? calorieTarget(input.burned);
  const protein = own("protein") ?? proteinTarget(input.weightKg, input.heightCm);
  const fat = own("fat") ?? { value: Math.round((kcal.value * FAT_SHARE) / 9), custom: false, basis: `${Math.round(FAT_SHARE * 100)}% of your ${kcal.value.toLocaleString("en-US")} kcal` };
  const left = kcal.value - protein.value * 4 - fat.value * 9;
  const carbs = own("carbs") ?? { value: Math.max(0, Math.round(left / 4)), custom: false, basis: "The calories left after protein and fat" };
  return { kcal, protein, carbs, fat };
}

/** A field's text: blank is Pulse's suggestion (null); else the number, or the error to show. */
export function parseMacro(key: Macro, text: string): { value: number | null; error: string | null } {
  if (!text.trim()) return { value: null, error: null };
  const r = parseNumber(MACRO_LIMITS[key], text);
  return r.error?.startsWith("Between") ? { value: null, error: `${r.error} ${MACRO_LIMITS[key].unit}` } : r;
}

/** Whatever is stored or sent → custom targets; anything missing, broken or out of range follows the suggestion. */
export function parseCustomTargets(raw: unknown): CustomTargets {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out = { ...NO_CUSTOM };
  for (const k of MACROS) {
    const t = o[k];
    if (typeof t === "number" && limitError(MACRO_LIMITS[k], t) === null) out[k] = t;
  }
  return out;
}

export type BalanceZone = "under" | "in" | "over";
export const ZONE_TOKEN: Record<BalanceZone, DataColor> = { under: "strain", in: "optimal", over: "warning" };
/** Intake below 90 % of the goal is Under and above 110 % Over; between (ends included) is In zone. */
export function zoneOf(kcalIn: number, goal: number): BalanceZone {
  const share = kcalIn / goal;
  return share < 0.9 ? "under" : share > 1.1 ? "over" : "in";
}
