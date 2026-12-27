"use server";
// Workouts made in Pulse: added by hand, saved from a detected activity, or recorded with the timer. Pulse doesn't ask
// Google for permission to write exercise, so each is a row of its own (source "pulse") that scores like any other.
import { and, eq, gt, lt } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { activityType, storedType } from "@/lib/activityTypes";
import { MAX_WORKOUT_S, MIN_WORKOUT_S } from "@/lib/live/recording";
import { currentUser, SIGNED_OUT } from "../auth";
import { getDb } from "../db";
import { exercises } from "../db/schema";
import { mostlyOverlap, PULSE_SOURCE } from "../exercises";
import { rescoreDays } from "../logging";
import { userTimeZone } from "../profile";
import { fromWall, localDay } from "../time";
import type { ActionResult } from "./journal";

/** Unix seconds (a timer, a detected window), or the wall clock in the profile's zone (`YYYY-MM-DDTHH:mm`, the form). */
const Moment = z.union([z.number().int().positive(), z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Choose a time")]);
const Title = z.string().trim().max(80, "At most 80 characters");

const Workout = z.object({
  type: z.string().refine((k) => !!activityType(k), "Choose an activity"),
  start: Moment,
  end: Moment,
  title: Title.optional(),
  distanceKm: z.number().positive("Distance must be more than 0").max(1000, "At most 1,000 km").nullish(),
  kcal: z.number().int("Calories are a whole number").min(1, "Calories must be more than 0").max(20_000, "At most 20,000 kcal").nullish(),
});
export type WorkoutInput = z.input<typeof Workout>;

const refresh = () => revalidatePath("/", "layout");

/** Saves a finished workout. Saving the same one twice (a retry after a lost answer) keeps one. */
export async function saveWorkout(input: WorkoutInput): Promise<ActionResult<{ id: string }>> {
  const user = await currentUser();
  if (!user) return SIGNED_OUT;
  const { userId } = user;
  const r = Workout.safeParse(input);
  if (!r.success) return { ok: false, error: r.error.issues[0].message };
  const v = r.data;
  const db = getDb();
  const tz = await userTimeZone(db, userId);
  if (!tz) return { ok: false, error: "Finish setting up your profile first" };
  const at = (m: number | string) => (typeof m === "number" ? m : fromWall(m, tz));
  const [startTs, endTs] = [at(v.start), at(v.end)];
  const now = Math.floor(Date.now() / 1000);
  if (endTs <= startTs) return { ok: false, error: "End after the start" };
  if (endTs > now + 60) return { ok: false, error: "Can’t add an activity in the future" };
  if (startTs < now - 366 * 86_400) return { ok: false, error: "Can’t add an activity more than a year back" };
  if (endTs - startTs < MIN_WORKOUT_S) return { ok: false, error: "An activity needs at least 2 minutes" };
  if (endTs - startTs > MAX_WORKOUT_S) return { ok: false, error: "An activity is 24 hours at most" };

  const type = storedType(v.type);
  const day = localDay(startTs, tz);
  const id = `pulse-${startTs}`;
  const near = await db
    .select({ id: exercises.id, type: exercises.type, startTs: exercises.startTs, endTs: exercises.endTs })
    .from(exercises)
    .where(and(eq(exercises.userId, userId), lt(exercises.startTs, endTs), gt(exercises.endTs, startTs)));
  if (near.some((e) => e.id === id && e.type === type && e.endTs === endTs)) return { ok: true, data: { id } };
  // Two rows over the same minutes would count its Strain twice.
  if (near.some((e) => e.id === id || mostlyOverlap(e, { startTs, endTs }))) return { ok: false, error: "There’s already an activity at this time" };

  await db.insert(exercises).values({
    userId,
    id,
    day,
    startTs,
    endTs,
    type,
    name: v.title || activityType(v.type)!.label,
    calories: v.kcal ?? null,
    distanceM: v.distanceKm != null ? Math.round(v.distanceKm * 1000) : null,
    source: PULSE_SOURCE,
  }).onConflictDoNothing();
  await rescoreDays(db, userId, [day]);
  refresh();
  return { ok: true, data: { id } };
}

const own = (userId: number, id: string) => and(eq(exercises.userId, userId), eq(exercises.id, id), eq(exercises.source, PULSE_SOURCE));
const NOT_OWN = { ok: false, error: "This activity can’t be changed in Pulse" } as const;

const Rename = z.object({ id: z.string().min(1).max(300), title: Title.min(1, "Enter a name") });

/** Renames a workout made in Pulse. */
export async function renameWorkout(input: z.input<typeof Rename>): Promise<ActionResult> {
  const user = await currentUser();
  if (!user) return SIGNED_OUT;
  const r = Rename.safeParse(input);
  if (!r.success) return { ok: false, error: r.error.issues[0].message };
  const db = getDb();
  const [row] = await db.update(exercises).set({ name: r.data.title }).where(own(user.userId, r.data.id)).returning({ day: exercises.day });
  if (!row) return NOT_OWN;
  // The Energy Bank keeps the names of what drained it.
  await rescoreDays(db, user.userId, [row.day]);
  refresh();
  return { ok: true, data: undefined };
}

const Delete = z.object({ id: z.string().min(1).max(300) });

/** Deletes a workout made in Pulse. The caller leaves its page and refreshes: revalidating here would show that page's 404 first. */
export async function deleteWorkout(input: z.input<typeof Delete>): Promise<ActionResult> {
  const user = await currentUser();
  if (!user) return SIGNED_OUT;
  const r = Delete.safeParse(input);
  if (!r.success) return { ok: false, error: r.error.issues[0].message };
  const db = getDb();
  const [row] = await db.delete(exercises).where(own(user.userId, r.data.id)).returning({ day: exercises.day });
  if (!row) return NOT_OWN;
  await rescoreDays(db, user.userId, [row.day]);
  return { ok: true, data: undefined };
}
