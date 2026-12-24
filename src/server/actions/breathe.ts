"use server";
import { revalidatePath } from "next/cache";
import { currentUser, SIGNED_OUT } from "../auth";
import { addBreatheSession, BreatheSession } from "../breathe";
import { getDb } from "../db";
import type { ActionResult } from "./journal";

/** Keeps a Breathe session of 30 seconds or more. */
export async function saveBreatheSession(input: BreatheSession): Promise<ActionResult> {
  const user = await currentUser();
  if (!user) return SIGNED_OUT;
  const r = BreatheSession.safeParse(input);
  if (!r.success || r.data.at > Date.now()) return { ok: false, error: "That session can’t be saved" };
  await addBreatheSession(getDb(), user.userId, r.data);
  revalidatePath("/breathe");
  return { ok: true, data: undefined };
}
