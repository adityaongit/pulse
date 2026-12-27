// The chart explorer's pure model: series in explorer form (x = day index or minutes from local midnight), the range
// windows, the y axes for a visible window (fixed, from zero, fitted, or aligned to the primary grid for a compare
// series), the summary row and the readout's text per point. The same rules as Pulse Mobile's src/screens/chart/model.ts.
import {
  alignedScale,
  barsWeight,
  clampStart,
  dayTickLevels,
  fullDayText,
  minuteText,
  minuteTickLevels,
  monthDayText,
  nearestValued,
  niceScale,
  rangeWindow,
  shortDayText,
  windowStats,
  type ExplorerRange,
  type TickLevel,
  type WindowStats,
} from "@/lib/chartmath";
import { formatValue, isSymbolUnit, type FormatKey, type TimeFormat } from "@/lib/format";
import type { ChartColorBy, ChartDayVM, ChartDef, ChartSeriesVM, DayView } from "@/server/queries/chart";

export type Range = ExplorerRange | "day";
export const DAILY_RANGES: readonly ExplorerRange[] = ["w", "m", "6m", "1y", "all"];
/** The toggle's short label and its spoken form. */
export const RANGE_TEXT: Record<Range, [string, string]> = { day: ["Day", "One day"], w: ["W", "1 week"], m: ["M", "1 month"], "6m": ["6M", "6 months"], "1y": ["1Y", "1 year"], all: ["All", "All time"] };

/** The `r` param: a known range, `day` only for a metric with a day view; else `m` (or `day` for a day-only view). */
export function parseRange(raw: unknown, hasDay: boolean): Range {
  if (raw === "day") return hasDay ? "day" : "m";
  return (DAILY_RANGES as readonly unknown[]).includes(raw) ? (raw as ExplorerRange) : "m";
}

export type Mark = "bar" | "line";
export type SeriesColor = ChartColorBy | "zones";

/** One series as the explorer draws it. `xs` ascending; a null y is a gap (or skipped, for a sparse series). */
export type Series = {
  key: string;
  label: string;
  unit?: string;
  format: FormatKey;
  colorBy: SeriesColor;
  mark: Mark;
  sparse: boolean;
  /** A fixed y domain (band and stress metrics). */
  fixed?: [number, number];
  /** A line whose axis starts at zero, like bars (Day Strain builds up from nothing). */
  zero?: boolean;
  /** A running total (Day Strain so far): the window's numbers are where it stood and what it gained, not a mean. */
  cumulative?: boolean;
  xs: number[];
  ys: (number | null)[];
  /** Per point: today's running total of a metric that accrues through the day (drawn faded, kept out of stats). */
  partial?: boolean[];
};

/** A daily metric: x is the index into `vm.days`. */
export function dailySeries(def: ChartDef, vm: ChartSeriesVM): Series {
  return {
    key: def.key,
    label: def.label,
    ...(def.unit && { unit: def.unit }),
    format: def.format,
    colorBy: def.colorBy,
    mark: def.mark,
    sparse: !!def.sparse,
    ...(def.domain && { fixed: def.domain }),
    xs: vm.days.map((_, i) => i),
    ys: vm.values,
    partial: vm.partial,
  };
}

/** `other`'s values on `primary`'s days (each by date; a day `other` lacks is a gap). */
export function alignDaily(primary: ChartSeriesVM, other: ChartSeriesVM): (number | null)[] {
  const at = new Map<string, number | null>();
  other.days.forEach((d, i) => at.set(d, other.values[i]));
  return primary.days.map((d) => at.get(d) ?? null);
}

export const DAY_COLOR: Record<DayView, SeriesColor> = { hr: "zones", strain: "strain", stress: "stress", energy: "band", sleep: "single" };
const DAY_FIXED: Partial<Record<DayView, [number, number]>> = { stress: [0, 100], energy: [0, 100] };

/** A day view: x is minutes from local midnight. */
export function daySeries(vm: ChartDayVM, label: string, unit: string | undefined, format: FormatKey): Series {
  return {
    key: vm.view,
    label,
    ...(unit && { unit }),
    format,
    colorBy: DAY_COLOR[vm.view],
    mark: "line",
    sparse: vm.view === "energy",
    ...(DAY_FIXED[vm.view] && { fixed: DAY_FIXED[vm.view] }),
    ...(vm.view === "strain" && { zero: true, cumulative: true }),
    xs: vm.xs,
    ys: vm.ys,
  };
}

/** The day views' series names (the legend's and the readout's), units and formats. */
export const DAY_VIEW: Record<DayView, { label: string; unit?: string; format: FormatKey }> = {
  hr: { label: "Heart rate", unit: "bpm", format: "int" },
  strain: { label: "Day strain", unit: "%", format: "int" },
  stress: { label: "Stress", format: "int" },
  sleep: { label: "Night heart rate", unit: "bpm", format: "int" },
  energy: { label: "Energy Bank", unit: "%", format: "int" },
};

// --- Day views: what sits beside each, and what the header says it draws ---

/** The day views that share a clock and can sit on one chart, with the metric that opens each. */
export const DAY_COMPARE: readonly { view: DayView; key: string }[] = [
  { view: "hr", key: "avg_hr" },
  { view: "strain", key: "strain" },
  { view: "stress", key: "stress" },
  { view: "energy", key: "energy" },
];

/** What a day view draws beside it unless told otherwise: the day's heart rate under Strain, stress and the Energy Bank. */
export const DAY_DEFAULT_COMPARE: Partial<Record<DayView, DayView>> = { strain: "hr", stress: "hr", energy: "hr" };

/** The `compare` param that turns a day view's default compare off. */
export const NO_COMPARE = "none";

/**
 * The day view drawn beside `view`: the one picked (the compare param's metric's day view) when it is another
 * clock-sharing view, nothing when the compare was turned off, else the view's default. The night stands alone.
 */
export function dayCompareView(view: DayView, picked: DayView | "none" | null): DayView | null {
  if (view === "sleep" || picked === NO_COMPARE) return null;
  if (picked && picked !== view && DAY_COMPARE.some((x) => x.view === picked)) return picked;
  return DAY_DEFAULT_COMPARE[view] ?? null;
}

const DAY_NOUN: Record<DayView, string> = { hr: "heart rate", strain: "strain", stress: "stress", energy: "the Energy Bank", sleep: "sleep" };
/** Each day view alone, and what it starts with when something sits beside it. */
const DAY_WHY = {
  strain: ["Strain as it builds through the day", "Strain as it builds"],
  stress: ["Stress minute by minute"],
  energy: ["Energy Bank through the day"],
  rhr: ["Heart rate against resting HR"],
  avg_hr: ["Heart rate against its average"],
  workouts: ["Heart rate, workouts highlighted"],
  hr: ["Heart rate minute by minute"],
};

/** The header's line under the metric's name: what its day view draws, and what sits beside it. Short enough for two lines. */
export function dayWhy(view: DayView, metric: string, compare: DayView | null): string {
  if (view === "sleep") return "Heart rate and sleep stages, overnight";
  const why = DAY_WHY[view !== "hr" ? view : metric === "rhr" || metric === "avg_hr" || metric === "workouts" ? metric : "hr"];
  return compare ? `${why.at(-1)}, with ${DAY_NOUN[compare]}` : why[0];
}

/** The labelled line a heart-rate day draws for its metric: the day's average for Average heart rate, else its resting heart rate. */
export function dayReference(metric: string, refs: ChartDayVM["refs"]): { y: number; label: string; name: string } | null {
  if (metric === "avg_hr") return refs.average !== null ? { y: refs.average, label: "Day average", name: "the day's average" } : null;
  return refs.resting !== null ? { y: refs.resting, label: "Resting HR", name: "resting HR" } : null;
}

export const STAGE_NAME = { awake: "Awake", rem: "REM", light: "Light", deep: "Deep" };

/** Per point of a night: the stage it falls in and that stretch's times ("REM · 02:14–02:37"); before bed or after waking, that. */
export function stageNotes(xs: readonly number[], stages: ChartDayVM["stages"], bed: number | null, wake: number | null, clock?: TimeFormat): string[] {
  const sorted = [...stages].sort((a, b) => a.from - b.from);
  const froms = sorted.map((s) => s.from);
  return xs.map((x) => {
    if (bed !== null && x < bed) return "Before sleep";
    if (wake !== null && x >= wake) return "After waking";
    const g = sorted[lastAtOrBefore(froms, x)];
    return g && x < g.to ? `${STAGE_NAME[g.stage]} · ${minuteText(g.from, clock)}–${minuteText(g.to, clock)}` : "";
  });
}

/** Per point of a running total: what it gained over the `window` minutes before ("+1.2 in the last hour"). */
export function gainNotes(series: Series, window = 60): string[] {
  return series.xs.map((x, i) => {
    const y = series.ys[i];
    if (y === null) return "";
    const before = runningAt(series, x - window) ?? 0;
    const gain = y - before;
    return gain >= 0.05 ? `+${formatValue(series.format, gain)} in the last hour` : "No change in the last hour";
  });
}

/** A stretch's length, short: "42 min", "1 h 5 min", "2 h". */
export function lengthText(minutes: number): string {
  const m = Math.max(1, Math.round(minutes));
  const h = Math.floor(m / 60);
  const r = m % 60;
  return !h ? `${r} min` : r ? `${h} h ${r} min` : `${h} h`;
}

/** Per point: the workout it falls in, with its length ("Run · 42 min"); null outside every workout. */
export function workoutNotes(xs: readonly number[], spans: ChartDayVM["spans"]): (string | null)[] {
  const workouts = spans.filter((s) => s.kind === "workout");
  return xs.map((x) => {
    const w = workouts.find((s) => x >= s.from && x <= s.to);
    return w ? `${w.label} · ${lengthText(w.to - w.from)}` : null;
  });
}

/** Per point: whether it falls inside a workout (the workouts day view draws those minutes in full and the rest quiet). */
export const inWorkouts = (xs: readonly number[], spans: ChartDayVM["spans"]): boolean[] => {
  const workouts = spans.filter((s) => s.kind === "workout");
  return xs.map((x) => workouts.some((s) => x >= s.from && x <= s.to));
};

/** The window that frames a day's workouts with an hour either side, inside the extent; null without any. */
export function workoutWindow(spans: ChartDayVM["spans"], extent: { min: number; max: number }): { start: number; span: number } | null {
  const workouts = spans.filter((s) => s.kind === "workout" && s.to > extent.min && s.from < extent.max);
  if (!workouts.length) return null;
  const a = Math.min(...workouts.map((s) => s.from)) - 60;
  const b = Math.max(...workouts.map((s) => s.to)) + 60;
  const span = Math.min(extent.max - extent.min, b - a);
  return { start: clampStart(a, span, extent.min, extent.max), span };
}

/** Index of the last entry of ascending `xs` at or before `x`; -1 when there is none. */
function lastAtOrBefore(xs: readonly number[], x: number): number {
  let lo = 0;
  let hi = xs.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= x) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

/** A running total's value at x: its last valued point at or before x; null before its first point. */
function runningAt(series: Series, x: number): number | null {
  for (let i = lastAtOrBefore(series.xs, x); i >= 0; i--) if (series.ys[i] !== null) return series.ys[i];
  return null;
}

/**
 * A running total over [from, to]: where it stood at the window's start (0 before its first point: nothing had
 * accrued) and end, and what it gained in between. Null throughout when the window ends before the total starts.
 */
export function runningStats(series: Series, from: number, to: number): { start: number | null; end: number | null; gained: number | null } {
  const end = runningAt(series, to);
  if (end === null) return { start: null, end: null, gained: null };
  const start = runningAt(series, from) ?? 0;
  return { start, end, gained: end - start };
}

// --- Text ---

/** The unit after a value: "%" tight, words after a space. */
export const unitText = (unit?: string) => (!unit ? "" : isSymbolUnit(unit) ? unit : ` ${unit}`);

/** "72 bpm", "64%", "--". */
export const valueText = (v: number | null | undefined, format: FormatKey, unit?: string) => {
  const s = formatValue(format, v);
  return s === "--" ? s : `${s}${unitText(unit)}`;
};

/** A signed difference in the metric's own format: "+4 bpm", "−1.2 kg". */
export function deltaText(d: number, format: FormatKey, unit?: string) {
  const s = formatValue(format, Math.abs(d));
  const zero = Number(s.replace(/[^\d.]/g, "")) === 0;
  return `${zero ? "±" : d > 0 ? "+" : "−"}${s}${unitText(unit)}`;
}

export type NoteBasis = {
  baseline?: { mean: number; sd: number } | null;
  average?: number | null;
  /** A named line the value is read against ("resting HR"): the difference from it. */
  reference?: { y: number; name: string } | null;
};

/** The readout's last line: against a named reference, the normal range, or the visible average (in that order of preference). */
export function noteFor(v: number | null, format: FormatKey, unit: string | undefined, basis: NoteBasis): string {
  if (v === null) return "";
  const { baseline, average, reference } = basis;
  if (reference) return `${deltaText(v - reference.y, format, unit)} vs. ${reference.name}`;
  if (baseline) {
    if (v > baseline.mean + baseline.sd) return "Above your normal range";
    if (v < baseline.mean - baseline.sd) return "Below your normal range";
    return "Within your normal range";
  }
  if (average != null) {
    const d = v - average;
    return formatValue(format, Math.abs(d)) === formatValue(format, 0) ? "At the average" : `${deltaText(d, format, unit)} vs. average`;
  }
  return "";
}

/** A day view's clock time: "14:05", and the day's end (its last minute's close) "24:00", never the next "00:00". */
const dayClock = (x: number, clock?: TimeFormat) => (Math.round(x) === 1440 && clock !== "12" ? "24:00" : minuteText(x, clock));

/** The date or time of each point: "Mon, Sep 28" (with the year when it isn't this year's), or "14:05". */
export function pointLabels(mode: "daily" | "day", xs: readonly number[], days: readonly string[] | null, today: string, clock?: TimeFormat): string[] {
  if (mode === "day" || !days) return xs.map((x) => dayClock(x, clock));
  const year = today.slice(0, 4);
  return days.map((d) => (d.slice(0, 4) === year ? shortDayText(d) : `${shortDayText(d)}, ${d.slice(0, 4)}`));
}

/** The visible window in words: "Sep 3 – Oct 7" (years when they differ from today's), or "06:00 – 14:30" (a day's end "24:00"). */
export function windowText(mode: "daily" | "day", from: number, to: number, days: readonly string[] | null, today: string, clock?: TimeFormat): string {
  if (mode === "day" || !days) return `${minuteText(from, clock)} – ${dayClock(to, clock)}`;
  const a = days[Math.max(0, Math.min(days.length - 1, Math.ceil(from)))];
  const b = days[Math.max(0, Math.min(days.length - 1, Math.floor(to)))];
  if (!a || !b) return "";
  const year = today.slice(0, 4);
  const fmt = (d: string) => (d.slice(0, 4) === year && a.slice(0, 4) === b.slice(0, 4) ? monthDayText(d) : fullDayText(d));
  return a === b ? fmt(a) : `${fmt(a)} – ${fmt(b)}`;
}

// --- Windows and axes ---

/** The x window a range shows: daily ranges end on day index `end`; the day view and All show everything. */
export function windowFor(range: Range, series: Series, end: number): { start: number; span: number } {
  if (range === "day") {
    const lo = series.xs[0] ?? 0;
    const hi = series.xs[series.xs.length - 1] ?? lo + 60;
    return { start: lo, span: Math.max(60, hi - lo) };
  }
  return rangeWindow(range, end, series.xs.length);
}

/** The full x extent the viewport may pan across, and the closest zoom. */
export function extentOf(mode: "daily" | "day", series: Series, from?: number, to?: number): { min: number; max: number; minSpan: number } {
  if (mode === "daily") return { min: -0.5, max: Math.max(0, series.xs.length - 1) + 0.5, minSpan: 4 };
  const lo = from ?? series.xs[0] ?? 0;
  const hi = to ?? series.xs[series.xs.length - 1] ?? lo + 60;
  return { min: lo, max: Math.max(hi, lo + 60), minSpan: 20 };
}

export type Domain = { lo: number; hi: number; ticks: number[] };

/** Evenly spaced ticks across a fixed domain (bands read best on their own cut points: 0 / 33 / 67 / 100). */
export function fixedDomain(lo: number, hi: number, n: number): Domain {
  const k = Math.max(1, n - 1);
  return { lo, hi, ticks: Array.from({ length: k + 1 }, (_, i) => Math.round((lo + ((hi - lo) * i) / k) * 1e6) / 1e6) };
}

/**
 * The primary y axis for the visible window [from, to]: a fixed domain as is; bars from zero; a line fitted to the
 * visible values. `extra` values (a reference line, the normal range) are kept in view.
 */
export function yDomain(series: Series, from: number, to: number, opts: { bars: boolean; extra?: (number | null | undefined)[]; count?: number }): Domain {
  const count = opts.count ?? 5;
  if (series.fixed) return fixedDomain(series.fixed[0], series.fixed[1], series.fixed[1] === 3 ? 4 : count);
  const s = windowStats(series.xs, series.ys, from, to);
  const extra = (opts.extra ?? []).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const all = windowStats(series.xs, series.ys, -Infinity, Infinity);
  const lo = Math.min(...(s.min !== null ? [s.min] : all.min !== null ? [all.min] : [0]), ...extra);
  const hi = Math.max(...(s.max !== null ? [s.max] : all.max !== null ? [all.max] : [1]), ...extra);
  return niceScale(lo, hi, count, (opts.bars || !!series.zero) && lo >= 0);
}

/** The compare series' axis for the visible window, its ticks on the primary's grid rows (`n` of them). */
export function compareDomain(series: Series, from: number, to: number, n: number): Domain {
  if (series.fixed) return fixedDomain(series.fixed[0], series.fixed[1], n);
  const s = windowStats(series.xs, series.ys, from, to);
  const all = windowStats(series.xs, series.ys, -Infinity, Infinity);
  const lo = s.min ?? all.min ?? 0;
  const hi = s.max ?? all.max ?? 1;
  return alignedScale(lo, hi, n);
}

/** Whether a series draws bars over a window `span` wide (the crossfade's midpoint). */
export const drawsBars = (series: Series, span: number) => series.mark === "bar" && barsWeight(span) >= 0.5;

/** The window's stats; today's running total ("so far") isn't a day's value yet, so it stays out of them. */
export const summaryOf = (series: Series, from: number, to: number): WindowStats =>
  windowStats(series.xs, series.partial ? series.ys.map((y, i) => (series.partial![i] ? null : y)) : series.ys, from, to);

/** Tick levels for the x axis. */
export function levelsFor(mode: "daily" | "day", days: readonly string[] | null, from: number, to: number, clock?: TimeFormat): TickLevel[] {
  if (mode === "daily" && days) return dayTickLevels(days);
  // A day's last tick is its end, 24:00.
  return minuteTickLevels(from, to, clock).map((l) => ({ ...l, ticks: l.ticks.map((t) => ({ ...t, text: dayClock(t.x, clock) })) }));
}

/**
 * For each primary point, the index of the compare point shown beside it in the readout: the same day (daily), or
 * the nearest valued minute within `maxGap` minutes (day views sample at different rates); -1 for none.
 */
export function compareIndex(mode: "daily" | "day", primary: Series, compare: Series, maxGap = 10): number[] {
  if (mode === "daily") return primary.xs.map((_, i) => (i < compare.ys.length && compare.ys[i] !== null ? i : -1));
  return primary.xs.map((x) => nearestValued(compare.xs, compare.ys, x, maxGap));
}

/** One row of the plot: the primary's and the compare's value at `x`, and the points of each that the readout names there. */
export type PlotRow = { x: number; y: number | null; c: number | null; i: number; j: number };

/** A series at `x`: its own point, or on the straight line between the two points around it; null in a gap. */
function sampleAt(s: Series, x: number): number | null {
  const i = lastAtOrBefore(s.xs, x);
  if (i < 0) return null;
  const a = s.ys[i];
  if (s.xs[i] === x) return a;
  const b = s.ys[i + 1];
  return a === null || b == null ? null : a + ((b - a) * (x - s.xs[i])) / (s.xs[i + 1] - s.xs[i]);
}

/**
 * Both series on one list of x, for a chart that takes one row per x: a day's views sample every one, two or five
 * minutes, so each is read off its own line at every x of either. `j` is -1 without a compare value nearby.
 */
export function plotRows(mode: "daily" | "day", primary: Series, compare: Series | null): PlotRow[] {
  const near = compare ? compareIndex(mode, primary, compare) : null;
  if (mode === "daily" || !compare) return primary.xs.map((x, i) => ({ x, y: primary.ys[i], c: compare?.ys[i] ?? null, i, j: near?.[i] ?? -1 }));
  const xs = [...new Set([...primary.xs, ...compare.xs])].sort((a, b) => a - b);
  return xs.map((x) => {
    const i = nearestValued(primary.xs, primary.ys, x, 10);
    return { x, y: sampleAt(primary, x), c: sampleAt(compare, x), i, j: i < 0 ? nearestValued(compare.xs, compare.ys, x, 10) : near![i] };
  });
}
