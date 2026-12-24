// A person's own targets (user_prefs): the Weekly plan, the daily goals and the nutrition targets, each read with its
// model's own tolerant parser, so an old or damaged value falls back field by field.
import { z } from "zod";
import { parsePlan, PLAN_DEFAULTS } from "@/core/algorithms/weeklyPlan";
import { DEFAULT_GOALS, parseGoals } from "@/lib/goals";
import { NO_CUSTOM, parseCustomTargets } from "@/lib/nutrition";
import type { Db } from "./db";
import { getPref } from "./prefs";

export const planOf = (v: unknown) => parsePlan(JSON.stringify(v ?? null));

export const getPlan = (db: Db, userId: number) => getPref(db, userId, "weekly_plan", z.unknown().transform(planOf), PLAN_DEFAULTS);
export const getGoals = (db: Db, userId: number) => getPref(db, userId, "goals", z.unknown().transform(parseGoals), DEFAULT_GOALS);
export const getCustomTargets = (db: Db, userId: number) => getPref(db, userId, "nutrition_targets", z.unknown().transform(parseCustomTargets), NO_CUSTOM);
