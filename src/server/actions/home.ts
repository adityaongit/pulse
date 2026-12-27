"use server";
// A person's Home: which sections it shows and in what order (Edit Home), and whether the Journal shows at all.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { type HomeLayout, isDefaultLayout, resolveLayout } from "@/lib/homeLayout";
import { currentUser, SIGNED_OUT } from "../auth";
import { getDb } from "../db";
import { setPref } from "../prefs";
import type { ActionResult } from "./journal";

const Keys = z.array(z.string().max(40)).max(40);
const Layout = z.object({ order: Keys, hidden: Keys });

/** Saves Home's layout, unknown keys dropped. The default is stored as nothing, so a later default change reaches it. */
export async function saveHomeLayout(input: HomeLayout): Promise<ActionResult> {
  const user = await currentUser();
  if (!user) return SIGNED_OUT;
  const r = Layout.safeParse(input);
  if (!r.success) return { ok: false, error: "That layout can’t be saved" };
  const layout = resolveLayout(r.data);
  await setPref(getDb(), user.userId, "home_layout", isDefaultLayout(layout) ? null : layout);
  revalidatePath("/");
  return { ok: true, data: undefined };
}

/** Settings › App › Show Journal. Entries stay; only the tab, Home's card and the check-in button go. */
export async function setJournalHidden(hidden: boolean): Promise<ActionResult> {
  const user = await currentUser();
  if (!user) return SIGNED_OUT;
  const r = z.boolean().safeParse(hidden);
  if (!r.success) return { ok: false, error: "Choose on or off" };
  await setPref(getDb(), user.userId, "journal_hidden", r.data || null);
  revalidatePath("/", "layout");
  return { ok: true, data: undefined };
}
