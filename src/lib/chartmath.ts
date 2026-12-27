// Pure maths for the chart explorer: the nearest point to the pointer, viewport zoom and pan, nice and aligned axes, range
// windows, window statistics and the axis' tick levels. The same functions as Pulse Mobile's src/lib/chartmath.ts.

import { clock, type TimeFormat } from "./format";

// --- Nearest point ---

/** Index of the entry of ascending `xs` nearest to `x`; -1 when `xs` is empty. Binary search. */
export function nearestIndex(xs: readonly number[], x: number): number {
  const n = xs.length;
  if (!n) return -1;
  if (x <= xs[0]) return 0;
  if (x >= xs[n - 1]) return n - 1;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= x) lo = mid;
    else hi = mid;
  }
  return x - xs[lo] <= xs[hi] - x ? lo : hi;
}

/**
 * Index of the entry nearest to `x` that has a value (a gap never takes the cursor); -1 when no entry within
 * `maxGap` of `x` (in x units) has one.
 */
export function nearestValued(xs: readonly number[], ys: readonly (number | null)[], x: number, maxGap = Infinity): number {
  const i = nearestIndex(xs, x);
  if (i < 0) return -1;
  let best = -1;
  let bestD = Infinity;
  for (let k = 0; k < xs.length; k++) {
    // Walk outwards from i on both sides; stop once both sides are farther than the best so far.
    const l = i - k;
    const r = i + k;
    const dl = l >= 0 ? Math.abs(xs[l] - x) : Infinity;
    const dr = r < xs.length ? Math.abs(xs[r] - x) : Infinity;
    if (dl > bestD && dr > bestD) break;
    if (l >= 0 && ys[l] != null && dl < bestD) {
      best = l;
      bestD = dl;
    }
    if (r < xs.length && ys[r] != null && dr < bestD) {
      best = r;
      bestD = dr;
    }
    if (l < 0 && r >= xs.length) break;
  }
  return bestD <= maxGap ? best : -1;
}

// --- Viewport (the explorer's visible x window) ---

/** `start` moved so the window [start, start + span] stays inside [min, max] (a wider window pins to `min`). */
export function clampStart(start: number, span: number, min: number, max: number): number {
  if (span >= max - min) return min;
  return start < min ? min : start + span > max ? max - span : start;
}

/**
 * The window after zooming `scale`× (2 = twice as close) about data x `focal`: the focal point stays where it was on
 * screen, the span stays within [minSpan, max − min] and the window inside [min, max].
 */
export function zoomViewport(start: number, span: number, focal: number, scale: number, min: number, max: number, minSpan: number): { start: number; span: number } {
  const full = max - min;
  const s = !(scale > 0) ? 1 : scale;
  const next = Math.min(full, Math.max(Math.min(minSpan, full), span / s));
  const t = span > 0 ? (focal - start) / span : 0.5;
  return { start: clampStart(focal - t * next, next, min, max), span: next };
}

// --- Axes ---

const STEPS = [1, 2, 2.5, 5, 10];

/** The smallest "nice" step (1, 2, 2.5, 5 × 10^k) at or above `raw`. */
export function niceStep(raw: number): number {
  if (!(raw > 0) || !Number.isFinite(raw)) return 1;
  const mag = 10 ** Math.floor(Math.log10(raw));
  for (const m of STEPS) if (m * mag >= raw - 1e-12) return m * mag;
  return 10 * mag;
}

const round6 = (v: number) => Math.round(v * 1e6) / 1e6;

/**
 * A nice linear axis around [lo, hi] with about `count` ticks: the domain is rounded out to whole steps. `zero` keeps
 * the floor at 0 for data that never goes below it (bars). A flat or empty range still gets a usable axis.
 */
export function niceScale(lo: number, hi: number, count = 4, zero = false): { lo: number; hi: number; ticks: number[] } {
  let a = Number.isFinite(lo) ? lo : 0;
  let b = Number.isFinite(hi) ? hi : 1;
  if (zero) a = Math.min(0, a);
  if (b < a) [a, b] = [b, a];
  if (b === a) {
    const pad = a === 0 ? 1 : Math.abs(a) * 0.1;
    b = a + pad;
    if (!zero) a = a - pad;
  }
  const step = niceStep((b - a) / Math.max(1, count - 1));
  const start = Math.floor(round6(a / step)) * step;
  const end = Math.ceil(round6(b / step)) * step;
  const ticks: number[] = [];
  for (let v = start; v <= end + step * 1e-6; v += step) ticks.push(round6(v));
  return { lo: round6(start), hi: round6(end), ticks };
}

/**
 * A secondary axis whose `n` ticks sit on the primary axis' `n` grid rows: the smallest nice step that covers
 * [lo, hi] in n − 1 steps, from a floor on a whole step. The compare series is drawn against it, so its grid
 * labels on the right line up with the left axis.
 */
export function alignedScale(lo: number, hi: number, n: number): { lo: number; hi: number; ticks: number[] } {
  const k = Math.max(1, n - 1);
  let a = Number.isFinite(lo) ? lo : 0;
  let b = Number.isFinite(hi) ? hi : 1;
  if (b < a) [a, b] = [b, a];
  if (b === a) {
    a -= Math.abs(a) * 0.1 || 1;
    b += Math.abs(b) * 0.1 || 1;
  }
  let step = niceStep((b - a) / k);
  for (let guard = 0; guard < 20; guard++) {
    const floor = Math.floor(round6(a / step)) * step;
    if (floor + step * k >= b - 1e-9) {
      const ticks = Array.from({ length: k + 1 }, (_, i) => round6(floor + i * step));
      return { lo: ticks[0], hi: ticks[k], ticks };
    }
    step = niceStep(step * 1.0001);
  }
  const ticks = Array.from({ length: k + 1 }, (_, i) => round6(a + ((b - a) * i) / k));
  return { lo: a, hi: b, ticks };
}

// --- Range windows and statistics ---

export type ExplorerRange = "w" | "m" | "6m" | "1y" | "all";
export const EXPLORER_DAYS: Record<Exclude<ExplorerRange, "all">, number> = { w: 7, m: 30, "6m": 182, "1y": 365 };

/**
 * The window a range shows on a daily series of `total` days (x = day index 0…total − 1, each day a unit wide band
 * centred on its index): the last N days ending on day `end`, or everything. At least one day; never past the data.
 */
export function rangeWindow(range: ExplorerRange, end: number, total: number): { start: number; span: number } {
  const min = -0.5;
  const max = Math.max(0, total - 1) + 0.5;
  const last = Math.min(Math.max(0, end), Math.max(0, total - 1));
  if (range === "all" || total <= 0) return { start: min, span: max - min };
  const span = Math.min(EXPLORER_DAYS[range], max - min);
  return { start: clampStart(last + 0.5 - span, span, min, max), span };
}

export type WindowStats = { min: number | null; max: number | null; avg: number | null; minIndex: number; maxIndex: number; count: number; total: number | null };

/** Min, max, mean and sum of the values with x inside [from, to] (`xs` ascending; nulls skipped). */
export function windowStats(xs: readonly number[], ys: readonly (number | null)[], from: number, to: number): WindowStats {
  let min: number | null = null;
  let max: number | null = null;
  let sum = 0;
  let count = 0;
  let minIndex = -1;
  let maxIndex = -1;
  for (let i = 0; i < xs.length; i++) {
    const v = ys[i];
    if (v === null || xs[i] < from || xs[i] > to) continue;
    if (min === null || v < min) {
      min = v;
      minIndex = i;
    }
    if (max === null || v > max) {
      max = v;
      maxIndex = i;
    }
    sum += v;
    count++;
  }
  return { min, max, avg: count ? sum / count : null, minIndex, maxIndex, count, total: count ? sum : null };
}

// --- Calendar text without Intl (cheap enough to label every day of several years) ---

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Weekday 0 (Sunday) – 6 of a YYYY-MM-DD day, in UTC so the runtime zone never shifts it. */
export const weekdayOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

/** "Sep 28". */
export const monthDayText = (day: string) => `${MONTHS[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8, 10))}`;

/** "Mon, Sep 28". */
export const shortDayText = (day: string) => `${WEEKDAYS[weekdayOf(day)]}, ${monthDayText(day)}`;

/** "Sep 28, 2026". */
export const fullDayText = (day: string) => `${monthDayText(day)}, ${day.slice(0, 4)}`;

/** "06:05" for minutes from local midnight (wrapping past either midnight), or "6:05 AM" on a 12-hour clock. */
export const minuteText = (m: number, format?: TimeFormat) => clock((((Math.round(m) % 1440) + 1440) % 1440) * 60_000, "UTC", format);

// --- Tick levels: one list of ticks per granularity, the explorer picks the finest that fits ---

export type Tick = { x: number; text: string };
/** `step` is the typical distance between ticks in x units (for choosing a level by the zoom). */
export type TickLevel = { step: number; ticks: Tick[] };

/**
 * Tick levels for a daily series (x = index into `days`): every day ("Mon 5"), every Monday ("Oct 6"), every month
 * ("Oct", the year at January), every quarter and every year.
 */
export function dayTickLevels(days: readonly string[]): TickLevel[] {
  const daily: Tick[] = [];
  const weekly: Tick[] = [];
  const monthly: Tick[] = [];
  const quarterly: Tick[] = [];
  const yearly: Tick[] = [];
  days.forEach((d, i) => {
    const dom = Number(d.slice(8, 10));
    const month = Number(d.slice(5, 7));
    const wd = weekdayOf(d);
    daily.push({ x: i, text: `${WEEKDAYS[wd]} ${dom}` });
    if (wd === 1) weekly.push({ x: i, text: monthDayText(d) });
    if (dom === 1) {
      const text = month === 1 ? d.slice(0, 4) : MONTHS[month - 1];
      monthly.push({ x: i, text });
      if ((month - 1) % 3 === 0) quarterly.push({ x: i, text });
      if (month === 1) yearly.push({ x: i, text });
    }
  });
  return [
    { step: 1, ticks: daily },
    { step: 7, ticks: weekly },
    { step: 30.44, ticks: monthly },
    { step: 91.3, ticks: quarterly },
    { step: 365.25, ticks: yearly },
  ];
}

const MINUTE_STEPS = [5, 10, 15, 30, 60, 120, 180, 360, 720];

/** Tick levels for an intraday series (x = minutes from local midnight) across [from, to]: whole clock times. */
export function minuteTickLevels(from: number, to: number, format?: TimeFormat): TickLevel[] {
  return MINUTE_STEPS.map((step) => {
    const ticks: Tick[] = [];
    for (let m = Math.ceil(from / step) * step; m <= to; m += step) ticks.push({ x: m, text: minuteText(m, format) });
    return { step, ticks };
  });
}

/** The finest level whose ticks sit at least `minPx` apart when `span` x units fill `widthPx`; the coarsest otherwise. */
export function pickLevel(levels: readonly { step: number }[], span: number, widthPx: number, minPx: number): number {
  if (!levels.length) return -1;
  const perUnit = span > 0 ? widthPx / span : 0;
  for (let i = 0; i < levels.length; i++) if (levels[i].step * perUnit >= minPx) return i;
  return levels.length - 1;
}

/**
 * The explorer's bars-to-line crossfade for a window `span` days wide: 1 (bars) up to `full` days, 0 (a line) from
 * `none` days, linear between, so zooming out melts the bars into the line instead of switching at a threshold.
 */
export function barsWeight(span: number, full = 55, none = 95): number {
  if (span <= full) return 1;
  if (span >= none) return 0;
  return (none - span) / (none - full);
}
