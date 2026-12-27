// The heart-rate alert: pick a zone at Start, and Pulse alerts when the heart rate stays outside it for 10 seconds, at
// most once a minute (Pulse Mobile's WorkoutService.checkAlert). Pure; recorder.ts vibrates and shows the cue.
import { zonesOf } from "@/core/engine/strain";

export const ALERT_ZONES = [1, 2, 3, 4, 5] as const;
const OUTSIDE_MS = 10_000;
const REPEAT_MS = 60_000;
/** One long buzz below the zone, three short ones above it. */
export const ALERT_PATTERN = { below: [600], above: [180, 120, 180, 120, 180] };

/** The zone's bpm range: from its lower bound to just under the next zone's (Zone 5 to max HR). */
export function alertBand(zone: number, maxHr: number, own?: readonly number[] | null): { low: number; high: number } {
  const z = zonesOf(maxHr, own);
  return { low: z.lowest[zone - 1], high: zone === 5 ? z.maxHr : z.lowest[zone] - 1 };
}

/** `cue`: what the screen shows, from the first alert until the heart rate is back in the zone. */
export type AlertState = { outsideSince: number | null; alertedAt: number | null; cue: "below" | "above" | null };
export const NO_ALERT: AlertState = { outsideSince: null, alertedAt: null, cue: null };

/** The state after a reading at `now` (ms), and whether it alerts. */
export function nextAlert(s: AlertState, bpm: number, band: { low: number; high: number }, now: number): { state: AlertState; fire: boolean } {
  if (bpm >= band.low && bpm <= band.high) return { state: { ...s, outsideSince: null, cue: null }, fire: false };
  const outsideSince = s.outsideSince ?? now;
  const fire = now - outsideSince >= OUTSIDE_MS && (s.alertedAt === null || now - s.alertedAt >= REPEAT_MS);
  const side = bpm > band.high ? "above" : "below";
  return { state: { outsideSince, alertedAt: fire ? now : s.alertedAt, cue: fire || s.cue ? side : null }, fire };
}
