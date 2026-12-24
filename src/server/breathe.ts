// The Breathe sessions a person finished (user_prefs "breathe_log"), newest first. Their own notes: no score reads them.
import { z } from "zod";
import { MIN_SESSION_MS, PROTOCOL_IDS } from "@/lib/live/breath";
import type { Db } from "./db";
import { getPref, setPref } from "./prefs";

/** Sessions kept; the page shows the newest few. */
const LOG_CAP = 50;

const Bpm = z.number().int().min(20).max(300).nullable();
export const BreatheSession = z.object({
  /** Start, epoch ms; also the session's key. */
  at: z.number().int().positive(),
  protocol: z.enum(PROTOCOL_IDS),
  ms: z.number().int().min(MIN_SESSION_MS).max(3_600_000),
  /** Ran to the end (not stopped early). */
  completed: z.boolean(),
  /** Mean bpm over the first and the last 20 seconds; null without a strap. */
  hrStart: Bpm,
  hrEnd: Bpm,
});
export type BreatheSession = z.infer<typeof BreatheSession>;

export const getBreatheLog = (db: Db, userId: number) => getPref(db, userId, "breathe_log", z.array(BreatheSession), []);

export async function addBreatheSession(db: Db, userId: number, s: BreatheSession) {
  const log = (await getBreatheLog(db, userId)).filter((x) => x.at !== s.at);
  await setPref(db, userId, "breathe_log", [s, ...log].sort((a, b) => b.at - a.at).slice(0, LOG_CAP));
}
