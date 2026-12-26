// Live Strain while an activity records: the day's Strain building beat by beat from a strap's Bluetooth heart rate, on
// the Pulse engine (src/core/engine/strain.ts): each reading's units (its zone weight × the seconds to the next reading,
// at most 2 minutes) add to the day's units, and Daily Strain is the percent of the day's awake steps and units. Today's
// stored units and steps are the base, so the live number carries on from the Strain on Home. The accumulator follows
// noop's analytics/LiveSessionEngine.kt (© 2026 NoopApp, PolyForm Noncommercial 1.0.0). A copy of Pulse Mobile's
// src/live/liveStrain.ts without its pace-to-target rate, which no screen shows.
//
// Display-only: nothing here is stored. The activity counts for real once the band's heart rate syncs.
import { dayStrain, weight, workoutStrain, zoneOf, type Zones, zonesOf } from "@/core/engine/strain";
import { JUMP_WINDOW_S, MAX_JUMP_BPM, MAX_PLAUSIBLE_BPM, maxSampleGapMin, MIN_PLAUSIBLE_BPM } from "@/core/scoring/strain";

export { MAX_JUMP_BPM };

/** Today's stored Daily Strain inputs: the units (waking plus workouts), the steps taken awake, the max HR they were counted on. */
export type StrainBase = { units: number; steps: number; maxHr?: number };

export type LiveStrainConfig = {
  maxHr: number;
  /** Today's stored Daily Strain inputs before the activity; null when there are none yet. */
  base: StrainBase | null;
  /** The person's own zone lower bounds, bpm; absent: 50–90 % of max HR. */
  zones?: readonly number[] | null;
};

export class LiveStrain {
  private readonly engineZones: Zones;
  readonly base: StrainBase;
  /** The activity's units so far. */
  units = 0;
  /** Credited seconds below Zone 1 ([0]) and in Zones 1–5. */
  readonly zoneSeconds = [0, 0, 0, 0, 0, 0];
  maxBpm: number | null = null;
  private last: { t: number; bpm: number } | null = null;
  private hrSum = 0;
  private hrMin = 0;

  constructor(c: LiveStrainConfig) {
    // The engine's zones use its own max HR (220 − age without the profile's), as stage 1 stored it, or the person's own.
    this.engineZones = zonesOf(c.base?.maxHr ?? c.maxHr, c.zones);
    this.base = c.base ?? { units: 0, steps: 0 };
  }

  /** Whether a reading at `t` (ms) counts: in range and not an impossible jump from the last one. */
  plausible(t: number, bpm: number): boolean {
    if (!(bpm >= MIN_PLAUSIBLE_BPM && bpm <= MAX_PLAUSIBLE_BPM)) return false;
    const l = this.last;
    return !(l && t - l.t <= JUMP_WINDOW_S * 1000 && Math.abs(bpm - l.bpm) > MAX_JUMP_BPM);
  }

  /**
   * One reading. The reading before it is credited with the gap up to this one (at most 2 minutes) at its own zone
   * weight; this one waits for the next. False when it was rejected.
   */
  add(t: number, bpm: number): boolean {
    const l = this.last;
    if (l && t <= l.t) return false;
    if (!this.plausible(t, bpm)) return false;
    if (l) {
      const min = Math.min((t - l.t) / 60_000, maxSampleGapMin);
      this.units += weight(l.bpm, this.engineZones) * min * 60;
      this.zoneSeconds[zoneOf(l.bpm, this.engineZones)] += min * 60;
      this.hrSum += l.bpm * min;
      this.hrMin += min;
    }
    this.last = { t, bpm };
    this.maxBpm = this.maxBpm === null ? bpm : Math.max(this.maxBpm, bpm);
    return true;
  }

  /** Starts a new run: the next reading is credited nothing for the gap before it (a pause or a reconnect). */
  restart(): void {
    this.last = null;
  }

  /** The activity's own Strain, a percent. */
  get sessionStrain(): number {
    return workoutStrain(this.units);
  }

  /** Day Strain now, a percent: the day's units before the activity plus its own, with the day's awake steps. */
  get dayStrain(): number {
    return dayStrain(this.base.steps, this.base.units + this.units);
  }

  /** Time-weighted mean bpm of the credited readings; null before two. */
  get avgHr(): number | null {
    return this.hrMin > 0 ? Math.round(this.hrSum / this.hrMin) : null;
  }
}
