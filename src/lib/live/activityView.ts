// What the live activity screen shows with a strap: the activity's own Strain and the day's on the Pulse engine
// (liveStrain.ts), heart rate, calories, and where the bpm sits in its zone. Pure. From Pulse Mobile's src/live.
import { zoneOf, zonesOf } from "@/core/engine/strain";
import { LiveStrain, MAX_JUMP_BPM } from "./liveStrain";
import type { LiveSetup, Sample } from "./recording";

/** A gap longer than this between readings is not observed time. */
export const MAX_GAP_MS = 10_000;

export type ActivityView = {
  /** The activity's own Strain and the day's now, percents. */
  activityStrain: number;
  dayNow: number;
  avgHr: number | null;
  maxHr: number | null;
  /** Estimated from heart rate (Keytel 2005); null without the body figures it needs. */
  kcal: number | null;
  /** Seconds below Zone 1 ([0]) and in Zones 1–5. */
  zoneSeconds: number[];
};

/**
 * Energy a minute from heart rate, Keytel et al. 2005 (J Sports Sci 23:289) without VO2max: kcal/min from bpm, weight
 * (kg) and age (years), by sex. Never negative: the equation is for exercise, and at rest it dips below zero.
 */
export function kcalPerMin(bpm: number, b: NonNullable<LiveSetup["body"]>): number {
  const kj = b.sex === "female"
    ? -20.4022 + 0.4472 * bpm - 0.1263 * b.weightKg + 0.074 * b.age
    : -55.0969 + 0.6309 * bpm + 0.1988 * b.weightKg + 0.2017 * b.age;
  return Math.max(0, kj / 4.184);
}

/** The readings' Strain, heart rate, zones and calories. Nothing is credited across a pause or a gap past MAX_GAP_MS. */
export function activityView(samples: readonly Sample[], setup: LiveSetup): ActivityView {
  const strain = new LiveStrain(setup);
  let kcal = 0;
  let previous: Sample | null = null;
  for (const s of withoutSpikes(samples)) {
    const gap: number = previous !== null && s[2] === previous[2] ? s[0] - previous[0] : 0;
    const run = gap > 0 && gap <= MAX_GAP_MS;
    if (!run) strain.restart();
    if (run && setup.body) kcal += (kcalPerMin(previous![1], setup.body) * gap) / 60_000;
    // Active elapsed time, not the wall clock, so a paused stretch never counts.
    previous = strain.add(s[0], s[1]) ? s : null;
  }
  return {
    activityStrain: strain.sessionStrain,
    dayNow: strain.dayStrain,
    avgHr: strain.avgHr,
    maxHr: strain.maxBpm,
    kcal: setup.body ? Math.round(kcal) : null,
    zoneSeconds: [...strain.zoneSeconds],
  };
}

/**
 * Drops a lone reading far from both its neighbours in the same run (a strap reconnecting sends one stale value, e.g.
 * 113 bpm between 80s), so it never becomes the max. MAX_JUMP_BPM is the same bound LiveStrain uses within a run.
 */
export function withoutSpikes(samples: readonly Sample[]): Sample[] {
  const run = (a: Sample | undefined, b: Sample): a is Sample => a !== undefined && a[2] === b[2];
  const far = (a: Sample, b: Sample) => Math.abs(a[1] - b[1]) > MAX_JUMP_BPM;
  return samples.filter((s, i) => {
    const [p2, p, n, n2] = [samples[i - 2], samples[i - 1], samples[i + 1], samples[i + 2]];
    const hasP = run(p, s);
    const hasN = run(n, s);
    // Between two readings it differs from both; at a run's edge, it differs from a neighbour that agrees with the next.
    if (hasP && hasN) return !(far(p, s) && far(n, s));
    if (hasN) return !(far(n, s) && run(n2, n) && !far(n2, n));
    if (hasP) return !(far(p, s) && run(p2, p) && !far(p2, p));
    return true;
  });
}

/** The bpm's zone 0–5 and how far through that zone it is (0–1), for the dot on the zone bar. */
export function zonePosition(bpm: number, maxHr: number, own?: readonly number[] | null): { zone: number; at: number } {
  const z = zonesOf(maxHr, own);
  const zone = zoneOf(bpm, z);
  // Zone 0 runs from 40 % of max HR (or below the person's own Zone 1) up to Zone 1; Zone 5 up to max HR.
  const lo = zone === 0 ? Math.min(Math.round(maxHr * 0.4), z.lowest[0] - 1) : z.lowest[zone - 1];
  const hi = zone === 5 ? z.maxHr : z.lowest[zone];
  return { zone, at: Math.min(1, Math.max(0, (bpm - lo) / Math.max(1, hi - lo))) };
}

/**
 * The word under the activity's Strain: with a target, where the day stands against it; without one, the activity's
 * Strain band (up to 40 light, 41–60 moderate, 61–79 strenuous, 80+ all out).
 */
export function strainWord(activityStrain: number, dayNow: number, target: readonly [number, number] | null): string {
  if (target) return dayNow < target[0] ? "Restorative" : dayNow <= target[1] ? "Optimal" : "Overreaching";
  const s = Math.round(activityStrain);
  return s >= 80 ? "All out" : s >= 61 ? "Strenuous" : s >= 41 ? "Moderate" : "Light";
}
