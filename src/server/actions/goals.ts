"use server";
// Settings › Goals & zones: the daily goals, the Weekly plan's targets and the nutrition targets (user_prefs). Each save
// sends the whole choice; the defaults are stored as nothing, so a later change to them reaches the person.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isDefaultPlan, MIN_SESSION, PLAN_KEYS, validatePlanTarget, type PlanKey } from "@/core/algorithms/weeklyPlan";
import { GOAL_KEYS, isDefaultGoals, limitError, parseGoals, TARGET_LIMITS, type Limit, type TargetKey } from "@/lib/goals";
import { MACRO_LIMITS, MACROS, parseCustomTargets, type Macro } from "@/lib/nutrition";
import { planErrorText } from "@/lib/weeklyPlan";
import { currentUser, SIGNED_OUT } from "../auth";
import { getDb } from "../db";
import { type PrefKey, setPref } from "../prefs";
import { planOf } from "../targets";
import type { ActionResult } from "./journal";

const inside = (l: Limit) => z.number().superRefine((v, c) => void (limitError(l, v) && c.addIssue({ code: "custom", message: limitError(l, v)! })));
const shape = <K extends string, T extends z.ZodType>(keys: readonly K[], of: (k: K) => T) => z.strictObject(Object.fromEntries(keys.map((k) => [k, of(k)])) as Record<K, T>);

const GoalsInput = z.object({ targets: shape(Object.keys(TARGET_LIMITS) as TargetKey[], (k) => inside(TARGET_LIMITS[k])), enabled: shape(GOAL_KEYS, () => z.boolean()) });
const PlanInput = z.object({
  targets: shape(PLAN_KEYS, (k: PlanKey) =>
    z.number().superRefine((v, c) => {
      const e = validatePlanTarget(k, v);
      if (e) c.addIssue({ code: "custom", message: planErrorText(e) });
    }),
  ),
  enabled: shape(PLAN_KEYS, () => z.boolean()),
  minSessionMin: inside({ ...MIN_SESSION, decimals: 0, unit: "min" }),
});
const NutritionInput = shape(MACROS, (k: Macro) => inside(MACRO_LIMITS[k]).nullable());

async function save<T>(key: PrefKey, schema: z.ZodType<T>, input: unknown, isDefault: (v: T) => boolean): Promise<ActionResult> {
  const user = await currentUser();
  if (!user) return SIGNED_OUT;
  const r = schema.safeParse(input);
  if (!r.success) return { ok: false, error: r.error.issues[0].message };
  await setPref(getDb(), user.userId, key, isDefault(r.data) ? null : r.data);
  revalidatePath("/", "layout");
  return { ok: true, data: undefined };
}

// The model's parser puts the keys in its own order, which the default check compares.
export async function saveGoals(input: z.input<typeof GoalsInput>): Promise<ActionResult> {
  return save("goals", GoalsInput, input, (v) => isDefaultGoals(parseGoals(v)));
}
export async function savePlan(input: z.input<typeof PlanInput>): Promise<ActionResult> {
  return save("weekly_plan", PlanInput, input, (v) => isDefaultPlan(planOf(v)));
}
export async function saveNutritionTargets(input: z.input<typeof NutritionInput>): Promise<ActionResult> {
  return save("nutrition_targets", NutritionInput, input, (v) => Object.values(parseCustomTargets(v)).every((t) => t === null));
}
