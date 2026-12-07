"use server";
// Onboarding and Settings › Profile (U19). One action for both: onboarding sends `onboarding=1` and moves on to Home.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { currentUser, SIGNED_OUT } from "../auth";
import { getDb } from "../db";
import { ProfileInput, saveHrZones, saveProfile, saveSleepGoal, SleepGoalInput } from "../profile";
import { requestSync } from "../worker";
import type { ActionResult } from "./journal";
import { safeInternalPath } from "@/lib/internal-redirect";

export type ProfileFormState =
  | { ok: true; error?: undefined; fields?: undefined }
  | { ok: false; error?: string; fields?: Partial<Record<keyof ProfileInput, string>> }
  | null;

const optional = (v: FormDataEntryValue | null) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);

export async function saveProfileAction(_: ProfileFormState, form: FormData): Promise<ProfileFormState> {
  const user = await currentUser();
  if (!user) return SIGNED_OUT;
  const timeFormat = form.get("timeFormat");
  const r = ProfileInput.safeParse({
    birthDate: form.get("birthDate"),
    sex: form.get("sex") ?? undefined,
    maxHr: optional(form.get("maxHr")),
    heightCm: optional(form.get("heightCm")),
    // Absent on onboarding, whose form does not ask: the stored value stays.
    waistCm: form.has("waistCm") ? optional(form.get("waistCm")) : undefined,
    timeZone: form.get("timeZone") ?? undefined,
    timeFormat: typeof timeFormat === "string" && timeFormat !== "" ? timeFormat : undefined,
  });
  if (!r.success) {
    const fields: Partial<Record<keyof ProfileInput, string>> = {};
    for (const i of r.error.issues) fields[i.path[0] as keyof ProfileInput] ??= i.path[0] === "birthDate" && i.code !== "custom" ? "Enter your birth date" : i.message;
    return { ok: false, fields };
  }
  // Scoring inputs mark every day for recompute; a clock-format change does not. The worker runs past its 5-minute gate so scores catch up now.
  if (await saveProfile(getDb(), user.userId, r.data)) requestSync({ userId: user.userId, force: true });
  revalidatePath("/", "layout");
  if (form.get("onboarding") === "1") redirect(safeInternalPath(form.get("next")));
  return { ok: true };
}

/** Settings › Goals: the sleep goal. Rescores the history when the hours change. */
export async function saveSleepGoalAction(input: SleepGoalInput): Promise<ActionResult> {
  const user = await currentUser();
  if (!user) return SIGNED_OUT;
  const r = SleepGoalInput.safeParse(input);
  if (!r.success) return { ok: false, error: r.error.issues[0].message };
  await saveSleepGoal(getDb(), user.userId, r.data);
  requestSync({ userId: user.userId, force: true });
  revalidatePath("/", "layout");
  return { ok: true, data: undefined };
}

/** Settings › Goals: the person's own heart-rate zone starts, or null for automatic. */
export async function saveHrZonesAction(input: number[] | null): Promise<ActionResult> {
  const user = await currentUser();
  if (!user) return SIGNED_OUT;
  const zones = z.array(z.number()).nullable().safeParse(input);
  if (!zones.success) return { ok: false, error: "Enter a whole number of bpm for each zone." };
  const r = await saveHrZones(getDb(), user.userId, zones.data);
  if ("error" in r) return { ok: false, error: r.error };
  if (r.changed) requestSync({ userId: user.userId, force: true });
  revalidatePath("/", "layout");
  return { ok: true, data: undefined };
}
