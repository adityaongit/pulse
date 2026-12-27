import type { JournalSection } from "@/lib/behaviors";
import type { BehaviorChip } from "@/core/algorithms/behaviorChips";
// View models returned by server/queries, one per screen (spec §7). Shapes mirror the U12 kit props
// (src/lib/reasons.ts Metric, ZoneBars' ZoneRow, DriverList's DriverItem…), importing only types from the kit.
// Conventions: instants are epoch **milliseconds** (as the kit's charts and cards take them), days are
// local `YYYY-MM-DD`, Strain is a percent and Stress runs 0–100 (docs/algorithms), and no number is ever NaN or ±Infinity.
import type { AutoSleepGoal } from "@/core/engine/sleep";
import type { PulseAgePlanItem } from "@/core/engine/pulseAge";
import type { DashboardKey } from "@/lib/dashboard";
import type { FormatKey, TimeFormat } from "@/lib/format";

import type { TrainingEffectVM } from "./training";
import type { TravelKind, TravelTotals } from "./travelTotals";
import type { ChipTone, GoodDirection, RecoveryBand as Band, StressLevel } from "@/lib/bands";
import type { Metric, MetricTag, ReasonCode } from "@/lib/reasons";

// Type-only: shared with the kit, erased at build, so no UI code reaches the server bundle.
export type { Band, ChipTone, GoodDirection, Metric, MetricTag, ReasonCode, StressLevel };
export type SleepStatus = "poor" | "sufficient" | "optimal";
export type ActivityKind = "run" | "ride" | "walk" | "strength" | "workout";

export type DayPoint = { day: string; value: number | null; provisional?: boolean };
/** 182 days ending on the selected day (the chart slices W / M / 6M). */
export type Trend = {
  points: DayPoint[];
  /** Personal normal range (mean ± 1 σ), when the chart shades one. */
  baseline?: { mean: number; sd: number } | null;
  /** Strain trend: today's Strain Target band. */
  target?: [number, number] | null;
};
/** A day's total with its parts; `parts` null when the day has a total but no breakdown. */
export type SplitPoint = DayPoint & { parts: Record<string, number> | null };
export type TimePoint = { t: number; v: number | null };
export type Span = { kind: "workout" | "sleep" | "nap"; label: string; start: number; end: number };

/** A key-statistics row or tile (KeyStatRow). */
export type KeyStat = {
  key: string;
  label: string;
  metric: Metric<number>;
  unit?: string;
  /** Mean over the 30 days before the selected day (or the comparison period). */
  average: number | null;
  sd?: number;
  direction: GoodDirection | "none";
  status?: SleepStatus;
  chip?: { tone: ChipTone; text: string };
  caption?: string;
  /** Detail route without `?d=`; U13 adds the day. */
  href?: string;
  /** Overrides the format the unit implies (extra metrics: `src/lib/extraMetrics.ts`). */
  format?: FormatKey;
};

export type ZoneRow = {
  zone: number;
  label: string;
  min: number;
  max: number | null;
  seconds: number;
  /** Activity only: the middle half (25th to 75th percentile) of this zone's share (0-1) over the last 30 days of the same kind. */
  typical?: { low: number; high: number };
};
export type StackedSegment = { key: string; label: string; count: number; color: string };

/** DriverList item. `delta` is in the list's unit; lists are sorted by |delta| descending. */
export type DriverItem = {
  key: string;
  label: string;
  delta: number;
  effect?: "positive" | "negative" | "none";
  yes?: number;
  no?: number;
  ci?: [number, number];
};

export type TimelineItem =
  | { kind: "sleep" | "nap"; id: string; day: string; minutes: number; start: number; end: number }
  | {
      kind: "activity";
      id: string;
      day: string;
      name: string;
      activityKind: ActivityKind;
      strain: Metric<number>;
      start: number;
      end: number;
      /** Recorded distance, or null when the workout has none (strength, a phone-less session). */
      distanceKm: number | null;
      /** Seconds per km, runs and walks with a distance only. */
      paceS: number | null;
    };

export type SleepPlanVM = {
  needMin: number;
  parts: { baselineMin: number; strainMin: number; debtMin: number; napMin: number };
  /** Tomorrow's typical wake, epoch ms. */
  wakeAt: number;
  weekend: boolean;
  plans: { key: "peak" | "perform" | "get_by"; label: "Peak" | "Perform" | "Get by"; share: number; sleepMin: number; bedtimeAt: number }[];
};

export type EnergyBankVM = {
  current: number;
  startLevel: number;
  /** Wake, epoch ms. */
  startAt: number;
  until: number;
  charged: number;
  /** Negative. */
  drained: number;
  /** Every 5 minutes from where the day's curve starts (midnight when it carries on from yesterday, else wake). */
  curve: TimePoint[];
  drains: { label: string; kind: "workout" | "activity" | "stress"; start: number; amount: number }[];
  naps: { start: number; end: number }[];
};

// ── Home ─────────────────────────────────────────────────────────────────────

export type HomeVM = {
  day: string;
  today: string;
  isToday: boolean;
  /** 30 days ending today (extended back to include `day`). */
  strip: { day: string; recovery: number | null }[];
  dials: {
    sleep: Metric<number>;
    recovery: Metric<number>;
    /** Percent of a full day's load; can pass 100. */
    strain: Metric<number>;
    strainTarget: [number, number] | null;
    soFar: boolean;
    /** The one reason line under the dials: Recovery's, else Sleep's, else Strain's. */
    reason: { reason: ReasonCode; nightsLeft?: number } | null;
  };
  monitorAlert: { kind: "flagged" | "illness"; count: number; names: string[] } | null;
  /** `flagged`: vitals worth a warning; a low resting heart rate is `lowRhr` instead. */
  monitor: Metric<{ inRange: number; total: number; flagged: number; lowRhr: boolean }>;
  stress: Metric<{ value: number; level: StressLevel; at: number | null; dayAverage: boolean }>;
  activities: { title: "Today’s activities" | "Activities"; items: TimelineItem[]; detected: DetectedItem[] };
  energyBank: Metric<EnergyBankVM>;
  tonight: Metric<SleepPlanVM>;
  keyStats: KeyStat[];
  /** My Dashboard's editor: the metrics with no data in 30 days. */
  dashboard: { empty: DashboardKey[] };
  /** No heart rate on the day but the phone counted steps (spec §11 CD2): those stats lead Home. Null otherwise. */
  phone: KeyStat[] | null;
  weeklyTeaser: { period: string; start: string; end: string } | null;
  /** Morning outlook before 17:00 today, day in review after it and on past days (inferred I15); null with no data. */
  outlook: { kind: "outlook" | "review"; title: string; body: string } | null;
  /** Today's coach cards (Strain Coach, Recovery, Sleep), in order; empty on past days. */
  insights: { key: "strain" | "recovery" | "sleep"; title: string; body: string; href: string }[];
  /** The 7 days ending on `day`: was a check-in logged. */
  journalWeek: { day: string; done: boolean }[];
  /** My Plan (`FEATURES.myPlan`): Pulse has no plan source yet, so always null. */
  plan: { title: string; daysLeft: number; /** 0-1 */ done: number } | null;
  /** The Stress Monitor dashboard tile's line; null when the tile is not on the dashboard. */
  stressChart: Metric<StressDayChart> | null;
  /** The 7 days ending on `day`, oldest first: Strain % and Recovery %. */
  strainRecovery: { day: string; strain: number | null; recovery: number | null }[];
};

// ── Recovery ─────────────────────────────────────────────────────────────────

export type Contributor = {
  key: "hrv" | "rhr" | "resp" | "sleep" | "skinTemp";
  label: string;
  unit: string;
  metric: Metric<number>;
  baseline: { mean: number; sd: number } | null;
  /** Points this input moved today's Recovery (marginal; rows do not sum to the score). */
  points: number | null;
  direction: GoodDirection;
};

export type RecoveryVM = {
  day: string;
  isToday: boolean;
  recovery: Metric<number>;
  band: Band | null;
  /** The score's inputs with their baselines and points (the coach reads them). */
  contributors: Contributor[];
  /** The screen's rows, as the reference app shows them: today against the prior 30 days (spec §11 R34). */
  summary: KeyStat[];
  insight: string | null;
  /** Behavior Insights: what held the day before, toned by its next-day Recovery effect (docs/algorithms/behavior-chips.md). */
  behaviors: BehaviorChip[];
};

// ── Strain and Activity ──────────────────────────────────────────────────────

export type HrChart = { points: TimePoint[]; zones: ZoneRow[]; spans: Span[]; now: number | null };

export type ActivityItem = Extract<TimelineItem, { kind: "activity" }>;

/** `/activities`: one group per day with a workout (today always), newest first. */
export type ActivitiesVM = {
  today: string;
  /** How many days back the list reaches. */
  days: number;
  groups: { day: string; items: ActivityItem[]; minutes: number; steps: number | null; dayStrain: number | null; detected: DetectedItem[] }[];
  /** True when workouts exist before the window, so "Show older" has something to load. */
  older: boolean;
  cost: ActivityCostVM;
  /** Runs, walks and rides: this week's and month's running totals beside the ones before. */
  totals: Partial<Record<TravelKind, TravelTotals>>;
};

/** A stretch of raised heart rate with no workout recorded (stage 1, autoWorkout.ts): shown for reference, never scored. */
export type DetectedItem = { kind: "walk" | "run" | "cardio"; label: string; start: number; end: number; avgHr: number; steps: number | null };

/** One kind's Activity Cost; `change` and `nextMorning` are Recovery points. */
export type ActivityCostEntry = { kind: ActivityKind; name: string; sessions: number } & (
  | { reason: null; change: number; nextMorning: number; daysToBaseline: number | null; confidence: "building" | "solid" }
  | { reason: "not_enough_data" }
);

/** What each kind of workout costs next-morning Recovery, over all history. */
export type ActivityCostVM = {
  /** Mean Recovery the kinds are measured against; null with no Recovery yet. */
  baseline: number | null;
  /** "rest": days with no workout in the week before; "all": every day (too few rest days). */
  baselineKind: "rest" | "all";
  /** Workouts with a next-morning Recovery a kind needs before it is measured. */
  minSessions: number;
  items: ActivityCostEntry[];
};

export type StrainVM = {
  day: string;
  isToday: boolean;
  strain: Metric<number>;
  soFar: boolean;
  target: Metric<{ low: number; high: number; estimate: boolean; acwrRule: "capped" | "lifted" | null }>;
  summary: KeyStat[];
  coach: string | null;
  hr: Metric<HrChart>;
  zones: Metric<ZoneRow[]>;
  maxHr: number;
  /** How the zones are set: five on heart-rate reserve from the day's resting and max heart rate. */
  zoneNote: string;
  activities: ActivityItem[];
};

export type ActivityVM = {
  id: string;
  day: string;
  name: string;
  kind: ActivityKind;
  /** Made in Pulse, so it can be renamed and deleted here; a synced one cannot. */
  own: boolean;
  start: number;
  end: number;
  strain: Metric<number>;
  /** The mean strain of earlier activities of the same kind in the last 30 days (the hero's chip). */
  strainAverage: number | null;
  /** Runs and walks: steps inside the workout and the 30-day mean for the kind; null when none were counted. */
  steps: { value: number; average: number | null } | null;
  /** Cardio and muscular shares of the strain (0-1). Always null until a source estimates muscular load. */
  split: { cardio: number; muscular: number } | null;
  stats: KeyStat[];
  /** The longest distance or fastest pace of the last `of` earlier ones of its kind; null with neither. */
  bests: { longest: boolean; fastest: boolean; of: number } | null;
  insight: string | null;
  hr: Metric<HrChart>;
  zones: Metric<ZoneRow[]>;
  maxHr: number;
  /** How the zones are set: five on heart-rate reserve from the day's resting and max heart rate. */
  zoneNote: string;
  hrr: Metric<{ value: number; tone: ChipTone; label: "Good" | "Typical" | "Low" }>;
  /** Its Aerobic Training Effect; null without enough heart rate. */
  trainingEffect: TrainingEffectVM | null;
  /** This kind's Activity Cost, with the Recovery the morning after this workout. */
  cost: (Omit<ActivityCostVM, "items"> & { item: ActivityCostEntry; nextMorning: number | null }) | null;
};

// ── Sleep ────────────────────────────────────────────────────────────────────

export type SleepVM = {
  day: string;
  isToday: boolean;
  performance: Metric<number>;
  summary: KeyStat[];
  insight: string | null;
  /** null: a session without stages (Hypnogram empty copy). */
  stages: Metric<{
    bed: number;
    wake: number;
    segments: { stage: "awake" | "rem" | "light" | "deep"; start: number; end: number }[];
    rows: { stage: "awake" | "rem" | "light" | "deep"; label: string; pct: number; minutes: number; typical: [number, number] }[];
  }> | null;
  /** Hours asleep in the main sleep, against the prior 30 nights' mean (spec §7.5, §11 R9). */
  hours: Metric<{ asleepMin: number; average: number | null; sd?: number }>;
  /** Heart rate per minute across the main sleep, padded 15 minutes each side; a null minute is a gap. */
  nightHr: Metric<{ bed: number; wake: number; points: TimePoint[] }>;
  hoursVsNeed: Metric<{
    asleepMin: number;
    needMin: number;
    parts: { baselineMin: number; strainMin: number; debtMin: number; napMin: number };
    calibrating: boolean;
  }>;
  /** The last five nights' bed and wake times against the usual ones (WHOOP's Sleep Consistency chart); a missing night is null. */
  consistency: Metric<{
    pct: number;
    average: number | null;
    /**
     * Minutes from local midnight: bed negative when before it (22:30 is -90), wake positive. `typicalBed` and
     * `typicalWake` are that night's optimal times: the median of the 14 nights before it (WHOOP's moving dashed lines).
     */
    nights: ({ day: string; label: string; bed: number; wake: number; typicalBed: number | null; typicalWake: number | null } | null)[];
  }>;
  /** Time in bed, wake events, respiratory rate and sleep debt: the coach reads them; the screen does not show them (R33). */
  details: KeyStat[];
  /** Last night's deep + REM minutes against the prior 30 nights (the Restorative Sleep row, spec §11 R33). */
  restorative: Metric<{ minutes: number; average: number | null; sd?: number }>;
  /**
   * The Sleep Efficiency card: the share against the prior 30 nights, asleep and awake time, the wake events and where
   * each spell awake fell across the night (`at` and `width` as 0-1 of bed to wake).
   */
  efficiency: Metric<{ pct: number; average: number | null; sd?: number; asleepMin: number; awakeMin: number; wakeEvents: number | null; wakes: { at: number; width: number }[] }>;
  /** Sleep Stress by level (`FEATURES.sleepStress`): Pulse knows only the high share, a `summary` row, so always `no_data` (spec §11 R33). */
  sleepStress: Metric<SleepStressNight>;
  planner: Metric<SleepPlanVM & { weekdayWake: boolean }>;
};

/** A night's stress: the share in high stress against the prior 30 nights, the 0-100 line, and minutes at each level. */
export type SleepStressNight = {
  pct: number;
  average: number | null;
  bed: number;
  wake: number;
  points: TimePoint[];
  minutes: { high: number; medium: number; low: number };
};

// ── Health ───────────────────────────────────────────────────────────────────

export type VitalKey = "resp" | "spo2" | "restingHr" | "hrv" | "skinTempDev";
export type Vital = {
  key: VitalKey;
  label: string;
  short: string;
  unit: string;
  metric: Metric<number>;
  range: { low: number; high: number } | null;
  status: "in_range" | "high" | "low" | "no_data";
  chip: { tone: ChipTone; text: string } | null;
  /** 30 days ending on the day, for the vital sheet. */
  trend: Trend;
};

export type HealthHubVM = {
  day: string;
  /** `paceDelta`: this week's Pace of Aging minus last week's; null without both. */
  healthspan: Metric<{ pulseAge: number; deltaYears: number; pace: number | null; paceDelta: number | null }>;
  monitor: Metric<{ vitals: { key: VitalKey; short: string; status: Vital["status"] }[]; inRange: number; total: number }>;
  stress: Metric<{ highMin: number; typicalHighMin: number | null; /** Today’s weekday, short ("Mon"). */ weekday: string; spark: TimePoint[] }>;
  fitness: Metric<{ vo2max: number; category: string; percentile: number; acwr: number | null; acwrTone: ChipTone | null }>;
  /** The newest band reading (epoch ms), today or not, and the 30 minutes ending there (a null minute is a gap). */
  heartRate: { t: number; bpm: number; recent: (number | null)[] } | null;
  /** Energy Bank's level now, 0-100; null until there is one. */
  energy: number | null;
  /** Food logged today; null with none. */
  nutrition: { kcal: number; protein: number | null } | null;
};

/** Minute-mean heart rate (`t` epoch ms, a null minute is a gap) and the newest sample; the live route's answer too. */
export type HeartRateLive = { points: TimePoint[]; latest: { t: number; bpm: number } | null };

export type HeartRateVM = HeartRateLive & {
  day: string;
  isToday: boolean;
  /** The day's end, epoch ms: live points stop there. */
  end: number;
  restingHr: number | null;
  /** The day's zone bounds for the chart's bands; the open top zone ends at `maxHr`. */
  zoneBands: ZoneRow[];
  maxHr: number;
  zones: Metric<ZoneRow[]>;
  zoneNote: string;
};

export type HealthspanContributor = {
  key: string;
  group: "sleep" | "strain" | "fitness";
  label: string;
  unit: string;
  /** The mean of the 28 days Pulse Age uses. */
  metric: Metric<number>;
  target: number;
  years: number | null;
  domain: [number, number];
  higherIsBetter: boolean;
  caption?: string;
  /** "Outperforming" and its sentence (src/core/algorithms/healthspanFactor.ts); null without a value. */
  state: { title: string; body: string } | null;
  /** The factor's Trend View. */
  trendHref: string;
  explanation: string;
  source: string;
};

export type HealthspanVM = {
  day: string;
  weekStart: string;
  weekEnd: string;
  /** The stored day the result comes from (the shown week's Sunday, or the latest day). */
  asOf: string;
  nextUpdateInDays: number;
  age: number;
  /** `pace` is the weekly value (Mondays), null with fewer than 21 of the last 31 days scored for Recovery (`paceDays`). */
  result: Metric<{ pulseAge: number; deltaYears: number; pace: number | null; paceDays: number | null; paceProvisional: boolean; vo2maxSource: "run" | "daily" | "estimate" | null }>;
  insight: { title: string; body: string } | null;
  /** Pulse Age at each week end. */
  history: DayPoint[];
  contributors: HealthspanContributor[];
  /** What reaching each habit's target would do to Pulse Age, the most reachable first. */
  plan: PulseAgePlanItem[];
  /** Until the first Pulse Age: days with data so far, the contributors (by key) with a reading in the 28-day window, and the profile's height. */
  firstAge: { days: number; measured: string[]; heightCm: number | null } | null;
};

export type MonitorVM = {
  day: string;
  isToday: boolean;
  count: Metric<{ inRange: number; total: number; status: "within" | "low_rhr" | "out" | "illness"; outOfRange: number }>;
  illness: { level: string; score: number } | null;
  vitals: Vital[];
  heartRhythm: HeartRhythm;
  /** Weight and body fat always; blood glucose and core temperature only once the owner has ever had one. */
  measurements: Measurement[];
};

/** One ECG reading. `result` is Google's ResultClassification; `label`, `tone` and `explanation` are its copy. */
export type EcgReading = {
  id: string;
  /** Epoch ms. */
  at: number;
  day: string;
  /** Local "HH:mm". */
  time: string;
  result: string;
  label: string;
  tone: ChipTone;
  explanation: string;
  avgBpm: number | null;
};

/** Heart-rhythm records up to the selected day. */
export type HeartRhythm = {
  /** Newest first. */
  ecg: EcgReading[];
  irn: { count: number; /** Epoch ms of the newest. */ latestAt: number | null; latestDay: string | null };
};

/** The latest reading on or before the selected day, against the mean of readings in the 30 days before it. */
export type Measurement = KeyStat & { format: FormatKey };

/** A day's stress line: still minutes 0-3, the excluded spans (sleep, workouts) and, today, the latest reading. */
export type StressDayChart = { points: TimePoint[]; spans: Span[]; now: number | null };

export type StressVM = {
  day: string;
  isToday: boolean;
  gauge: Metric<{ value: number; level: StressLevel; at: number | null; dayAverage: boolean }>;
  insight: string | null;
  chart: Metric<StressDayChart>;
  levels: Metric<{
    lowMin: number;
    mediumMin: number;
    highMin: number;
    typicalDeltaMin: number | null;
    weekday: string;
    /** Mean minutes per level over the same weekday in the last 4 weeks; null without one. */
    typical: { lowMin: number; mediumMin: number; highMin: number } | null;
  }>;
  trend: Trend;
};

export type FitnessVM = {
  /** `source`: a measured value, Fitbit's estimate, or Pulse's own estimate when there is neither. */
  vo2: Metric<{ value: number; source: "run" | "daily" | "estimate"; sourceDay: string; percentile: number; category: string; ageBand: string; sex: "male" | "female" }>;
  /** Fitness Age from resting heart rate and activity (Nes 2011), and the VO2 max it estimates. */
  fitnessAge: Metric<{ fitnessAge: number; age: number; vo2max: number; method: "nes" | "uth"; activityIndex: number; restingHr: number; day: string }>;
  trend: Trend;
  trainingLoad: Metric<{ acwr: number; status: "detraining" | "optimal" | "pushing" | "high_risk"; tone: ChipTone }>;
  /** 90 days of CTL ("Fitness"), ATL ("Fatigue") and TSB ("Form"). */
  load: { day: string; ctl: number | null; atl: number | null; tsb: number | null }[];
  loadReason: { reason: ReasonCode; nightsLeft?: number } | null;
};

// ── Journal ──────────────────────────────────────────────────────────────────

/** A behaviour: its journal question and section come from the catalogue (src/lib/behaviors.ts); a custom one sits under "custom". */
export type JournalTag = { tag: string; label: string; question: string; section: JournalSection; isDefault: boolean; hidden: boolean };

/** More › Behaviours and Select Behaviors: every tag in journal order, hidden ones included. */
export type BehavioursVM = { tags: JournalTag[] };

export type JournalVM = {
  day: string;
  today: string;
  strip: { day: string; done: boolean }[];
  tags: JournalTag[];
  checkIn: { done: boolean; entries: Record<string, number>; details: Record<string, number>; note: string; yes: { tag: string; label: string }[] };
  teaser: { text: string; ready: boolean };
  history: { day: string; yes: string[] }[];
};

export type ImpactMetricKey = "recovery" | "hrv" | "sleep";
export type JournalInsightsVM = {
  metric: ImpactMetricKey;
  unit: "%" | "SD";
  items: (DriverItem & { avgWith: number | null; avgWithout: number | null })[];
  needsMore: { key: string; label: string; yes: number; no: number }[];
};

// ── Reports ──────────────────────────────────────────────────────────────────

export type ReportVM = {
  period: string;
  kind: "week" | "month";
  start: string;
  end: string;
  partial: boolean;
  prev: string | null;
  next: string | null;
  latestWeek: string | null;
  latestMonth: string | null;
  dials: { key: "sleep" | "recovery" | "strain"; label: string; metric: Metric<number>; delta: number | null }[];
  insight: string | null;
  bands: Metric<StackedSegment[]>;
  averages: KeyStat[];
  trainingBalance: Metric<{ status: "balanced" | "overreaching" | "undertrained"; word: string; acwr: number; line: string }>;
  topImpacts: DriverItem[];
  bestWorst: { label: "Best day" | "Worst day"; day: string; recovery: number; strain: number | null }[] | null;
  performance: PerformanceVM;
};

/** One of the period's biggest changes: "Sleep consistency", "−12%". */
export type ReportChange = { key: string; label: string; text: string; better: boolean };

/** The Performance Assessment: the period against the one before it and the person's weekly targets. */
export type PerformanceVM = {
  /** 1-2 plain-language focus points, most salient first. */
  focus: string[];
  /** Up to 2 improved, then up to 2 declined, the largest first. */
  changes: ReportChange[];
  /** Hours slept, nights at need and consistency. */
  sleep: KeyStat[];
  /** Moderate and vigorous minutes and strength sessions a week, daily steps, and runs and workouts when switched on. */
  activity: KeyStat[];
};

// ── More and Settings ────────────────────────────────────────────────────────

/** Matches the U12 ShellStatus context. */
export type ShellStatusVM = {
  mode: "demo" | "google";
  sync: { state: "ok" | "syncing" | "stale" | "error"; lastSuccessAt: number | null };
  connection: "connected" | "not_connected" | "not_linked" | "no_device" | "importing" | "auth_revoked" | "stale";
  importProgress?: { done: number; total: number };
  today: string;
  firstDay?: string;
  timeZone?: string;
  /** 24-hour or 12-hour. Display only. */
  timeFormat: TimeFormat;
  /** Consecutive worn days ending `asOf` (today, or yesterday early in the day); null at 0. */
  streak: { days: number; asOf: string } | null;
};

export type SettingsVM = {
  mode: "demo" | "google";
  source: {
    label: "Demo data" | "Google Health";
    status: "demo" | "not_connected" | "not_linked" | "no_device" | "connected" | "revoked";
    /** The grant predates scopes Pulse now asks for (logging to Google, 2026-10): Settings offers a reconnect. */
    needsPermissions?: boolean;
  };
  import: { done: number; total: number } | null;
  sync: { key: string; label: string; lastSuccessAt: number | null; status: "ok" | "stale" | "error" | "never"; error: string | null }[];
  profile: { birthDate: string; age: number; sex: "male" | "female"; maxHr: number; maxHrSource: "set" | "learned" | "estimated"; timeZone: string; timeFormat: TimeFormat; heightCm: number | null; waistCm: number | null };
  /** `estimate`: the automatic goal, from the nights before the best Recovery mornings; null without enough nights. */
  sleepGoal: { hours: number; method: "manual" | "automatic"; estimate: AutoSleepGoal | null };
  /** Zone starts in bpm: the person's own (null: automatic), the automatic ones, and the max HR they run to. */
  zones: { own: number[] | null; auto: readonly number[]; maxHr: number };
  version: string;
  scoringVersion: number;
};

export type MoreVM = {
  latestWeek: { period: string; start: string; end: string } | null;
  latestMonth: { period: string; start: string; end: string } | null;
  /** Periods with data, for the archive row's caption. */
  reportCount: number;
  /** Behaviours on the check-in sheet, and all of them. */
  behaviours: { shown: number; total: number };
  mode: "demo" | "google";
  version: string;
  scoringVersion: number;
};

/** Your data `/more/data`. */
export type YourDataVM = {
  /** First day with scores; null before any data. */
  first: string | null;
  /** Days in the daily-scores export. */
  days: number;
  /** Rows in the journal export. */
  answers: number;
  mode: "demo" | "google";
};

// ── Calendar (DateSwitcher month panel) ─────────────────────────────────────

/** One day's three headline scores; null when the day has none. Strain is a percentage and can pass 100. */
export type CalendarDayVM = { day: string; recovery: number | null; strain: number | null; sleep: number | null };
/** Every day of `month` ("YYYY-MM"), first to last. */
export type CalendarMonthVM = { month: string; days: CalendarDayVM[] };
