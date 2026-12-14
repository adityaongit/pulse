// Cooper 1968 12-minute run test (docs/algorithms/cooper.md). Estimates VO2max from a run's average pace,
// projecting the distance it would cover in 12 minutes. Fitness shows this estimate; Healthspan still scores
// Fitbit's own VO2max values.

/** Which VO2 max the Fitness page and Health hub show. Display only; Pulse Age always uses Fitbit's value. */
export type Vo2Source = "fitbit" | "cooper";

export type CooperRun = { day: string; distanceM: number | null; minutes: number };

export type CooperBest = { day: string; distanceM: number; minutes: number; vo2max: number };

export const cooperConfig = {
  /** The field test's duration. */
  testMinutes: 12,
  /** Shorter runs are ignored: an average pace held for less than this does not represent a 12-minute effort. */
  minRunMinutes: 10,
  /** The Fitness page looks for a qualifying run in this many days, inclusive. */
  lookbackDays: 90,
  /** Cooper 1968: VO2max = (distance in 12 minutes − 504.9 m) / 44.73. */
  interceptM: 504.9,
  divisor: 44.73,
};

/**
 * Cooper 1968 estimate from a run's distance and duration. The run's average speed is projected to 12 minutes.
 * Null for a missing or non-positive distance, a run under `minRunMinutes`, or a projection too short to score.
 */
export function cooperVo2max(distanceM: number | null, minutes: number): number | null {
  if (distanceM == null || !Number.isFinite(distanceM) || distanceM <= 0) return null;
  if (!Number.isFinite(minutes) || minutes < cooperConfig.minRunMinutes) return null;
  const distance12 = distanceM * (cooperConfig.testMinutes / minutes);
  const vo2max = (distance12 - cooperConfig.interceptM) / cooperConfig.divisor;
  return vo2max > 0 ? vo2max : null;
}

/**
 * The fastest qualifying run between two days, inclusive: the one with the highest 12-minute-equivalent pace.
 * A tie goes to the newer run. Null when none qualifies.
 */
export function bestCooperRun(runs: readonly CooperRun[], fromDay: string, toDay: string): CooperBest | null {
  let best: CooperBest | null = null;
  for (const run of runs) {
    if (run.day < fromDay || run.day > toDay) continue;
    const vo2max = cooperVo2max(run.distanceM, run.minutes);
    if (vo2max == null) continue;
    if (!best || vo2max > best.vo2max || (vo2max === best.vo2max && run.day > best.day))
      best = { day: run.day, distanceM: run.distanceM!, minutes: run.minutes, vo2max };
  }
  return best;
}

/** First day of the inclusive lookback ending on `day`. */
export const cooperLookbackStart = (day: string) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - (cooperConfig.lookbackDays - 1));
  return d.toISOString().slice(0, 10);
};
