// An activity being recorded with the timer: its state and the changes to it, pure so they can be tested. recorder.ts
// keeps the running one in localStorage, so it survives a reload.

/** Under 2 minutes nothing is saved (Pulse Mobile's MIN_EXERCISE_SEC); past a day it was forgotten, not trained. */
export const MIN_WORKOUT_S = 2 * 60;
export const MAX_WORKOUT_S = 24 * 3600;

/** A strap reading: active ms into the recording, bpm, and the run it belongs to (a pause starts the next one). */
export type Sample = readonly [elapsedMs: number, bpm: number, epoch: number];

/** What the live numbers start from, read once so a sync meanwhile can't count the same minutes twice. */
export type LiveSetup = {
  maxHr: number;
  /** The person's own zone lower bounds, bpm; null: 50–90 % of max HR. */
  zones: number[] | null;
  /** Today's stored Daily Strain inputs so far; null before any are stored. */
  base: { units: number; steps: number } | null;
  /** Today's Strain Target, a percent range. */
  target: [number, number] | null;
  /** For calories; null without a weight. */
  body: { age: number; weightKg: number; sex: "male" | "female" } | null;
};

export type Recording = {
  /** An activity type's key (src/lib/activityTypes.ts). */
  type: string;
  startedAt: number;
  /** Active time before the current run, ms. */
  activeMs: number;
  /** When the current run started; null while paused. */
  runAt: number | null;
  /** Set once Finish is pressed, so a save that has to be tried again keeps the real end. */
  endedAt: number | null;
  epoch: number;
  /** Draw today's Strain Target on the dial. */
  showTarget: boolean;
  /** The heart-rate alert's zone, 1–5. */
  alertZone: number | null;
  setup: LiveSetup | null;
  samples: Sample[];
};

export const newRecording = (o: Pick<Recording, "type" | "showTarget" | "alertZone">, now: number): Recording => ({
  ...o, startedAt: now, activeMs: 0, runAt: now, endedAt: null, epoch: 0, setup: null, samples: [],
});

/** Active time so far, ms: pauses are left out. */
export const elapsedMs = (r: Recording, now: number) => r.activeMs + (r.runAt === null ? 0 : Math.max(0, now - r.runAt));

export const pause = (r: Recording, now: number): Recording => (r.runAt === null ? r : { ...r, activeMs: elapsedMs(r, now), runAt: null, epoch: r.epoch + 1 });
export const resume = (r: Recording, now: number): Recording => (r.runAt === null ? { ...r, runAt: now, endedAt: null } : r);
/** Stops the clock and fixes the end; pressed again after a failed save, the first end stays. */
export const finish = (r: Recording, now: number): Recording => ({ ...pause(r, now), endedAt: r.endedAt ?? now });

/** A strap reading at `now`; ignored while paused, or when it isn't after the last one. */
export function addReading(r: Recording, bpm: number, now: number): Recording {
  if (r.runAt === null) return r;
  const at = elapsedMs(r, now);
  const last = r.samples.at(-1);
  return last && at <= last[0] ? r : { ...r, samples: [...r.samples, [at, bpm, r.epoch]] };
}

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** A stored recording back from JSON; null when it is missing or damaged. */
export function parseRecording(json: string | null): Recording | null {
  try {
    const r = JSON.parse(json ?? "null") as Recording | null;
    const ok = r && typeof r.type === "string" && isNum(r.startedAt) && isNum(r.activeMs) && isNum(r.epoch) && (r.runAt === null || isNum(r.runAt)) && Array.isArray(r.samples);
    return ok ? { ...r, endedAt: r.endedAt ?? null, setup: r.setup ?? null } : null;
  } catch {
    return null;
  }
}
