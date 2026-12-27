import { isLowRhr, isWarning } from "@/core/algorithms/healthMonitor";
import { BODY_METRICS, DASHBOARD_DEFAULT, DASHBOARD_LABEL, DASHBOARD_METRICS, type DashboardKey, isDashboardKey, PHONE_DEFAULT, PHONE_STATS, type ScoredKey } from "@/lib/dashboard";
import { EXTRA_METRICS, type ExtraKey, type ExtraMetric } from "@/lib/extraMetrics";
import { hmm } from "@/lib/format";
import type { ReasonCode } from "@/lib/reasons";
import { resolveLayout } from "@/lib/homeLayout";
import { metricHref, trendHref } from "@/lib/url";
import { and, desc, eq, gte, like, lte } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db";
import { dashboardMetrics, hrDays, journalEntries, reports } from "../db/schema";
import { getPref } from "../prefs";
import { addDays, localMinutes } from "../time";
import { insightOf as recoveryInsight } from "./recovery";
import { insightOf as sleepInsight } from "./sleep";
import { coach } from "./strain";
import { worn, zoneSum } from "./trendView";
import {
  activityKind,
  type DayRow,
  hrReason,
  loadDays,
  loadSeries,
  maybe,
  minutePoints,
  ms,
  none,
  nightReason,
  ok,
  planVM,
  priorStats,
  type QueryCtx,
  recoveryMetric,
  sleepMetric,
  strainMetric,
  stressNow,
  stressChartOf,
  exercisesBetween,
  timelineOf,
  todayOf,
  vitalReason,
  dayStartOf,
  finite,
  recoveryBand,
  dayStrainOf,
  nightNeedMin,
  vo2Of,
} from "./common";
import { detectedItem } from "./activityCost";
import type { ActivityKind, EnergyBankVM, HomeVM, KeyStat, Metric, VitalKey } from "./types";

export const VITAL_LABEL: Record<VitalKey, string> = {
  resp: "Respiratory rate",
  spo2: "Blood oxygen",
  restingHr: "Resting heart rate",
  hrv: "Heart rate variability",
  skinTempDev: "Skin temperature",
};

export async function getHome(day: string, ctx: QueryCtx): Promise<HomeVM> {
  const today = todayOf(ctx);
  const isToday = day === today;
  const stripStart = day < addDays(today, -29) ? day : addDays(today, -29);
  const [rows, exs, keys, weeklyTeaser, journal, ebSeries] = await Promise.all([
    // 30 days before the strip, and 6 more so a weekly row's prior 30 seven-day totals are whole.
    loadDays(ctx, addDays(stripStart, -36), today),
    exercisesBetween(ctx, day, day),
    dashboardKeys(ctx.db, ctx.userId),
    latestReport(ctx, "week"),
    journalWeek(ctx, day),
    loadSeries(ctx, day, "energy_bank"),
  ]);
  // The tile's line is a minute series, and strength time needs the workouts: read each only when it's on the dashboard.
  const [stressSeries, strength] = await Promise.all([
    keys.includes("stress") ? loadSeries(ctx, day, "stress") : null,
    keys.includes("strength") ? strengthMinutes(ctx, addDays(stripStart, -36), today) : new Map<string, number>(),
  ]);
  const row = rows.get(day);

  const recovery = recoveryMetric(row, isToday);
  const sleep = sleepMetric(row, isToday);
  const strain = strainMetric(row);
  const target = row?.strainTarget?.reason === null ? ([row.strainTarget.low, row.strainTarget.high] as [number, number]) : null;
  const firstReason = [recovery, sleep, strain].find((m) => m.value == null);

  const strip: HomeVM["strip"] = [];
  for (let d = stripStart; d <= today; d = addDays(d, 1)) strip.push({ day: d, recovery: rows.get(d)?.recovery?.value ?? null });

  return {
    day,
    today,
    isToday,
    strip,
    dials: {
      sleep,
      recovery,
      strain,
      strainTarget: target,
      soFar: isToday,
      reason: firstReason ? { reason: firstReason.reason!, ...(firstReason.nightsLeft !== undefined && { nightsLeft: firstReason.nightsLeft }) } : null,
    },
    monitorAlert: monitorAlert(row),
    monitor: monitorSummary(row, isToday),
    stress: stressNow(row, isToday),
    plan: null,
    stressChart: keys.includes("stress") ? stressChartOf(ctx, row, day, isToday, stressSeries, exs) : null,
    activities: { title: isToday ? "Today’s activities" : "Activities", items: timelineOf(row, day, exs), detected: (row?.detected ?? []).map(detectedItem) },
    energyBank: energyBankVM(ctx, row, day, isToday, ebSeries),
    tonight: planVM(ctx, row, isToday),
    keyStats: keyStats(rows, day, isToday, keys, strength),
    dashboard: { empty: emptyKeys(rows, day, isToday) },
    phone: phoneDay(rows, day, isToday),
    weeklyTeaser,
    outlook: outlookOf(ctx, row, { recovery, strain, target }, isToday),
    insights: isToday ? insightsOf(ctx, rows, row, day, { strain, target }) : [],
    journalWeek: journal,
    strainRecovery: Array.from({ length: 7 }, (_, k) => {
      const d = addDays(day, k - 6);
      const r = rows.get(d);
      const e = dayStrainOf(r?.s1);
      const rec = r?.recovery?.value;
      // A day without accrued effort is a gap; zero would show a misleading drop in Strain.
      const scored = finite(e) && (d !== today || e > 0);
      return { day: d, strain: scored ? e : null, recovery: finite(rec) ? rec : null };
    }),
  };
}

export const REVIEW_FROM_MIN = 17 * 60;
/** Strain as a whole percent: "42%". */
const pct = (x: number) => `${Math.round(x)}%`;

type DayScores = { recovery: Metric<number>; strain: Metric<number>; target: [number, number] | null };

export function outlookOf(ctx: QueryCtx, row: DayRow | undefined, s: DayScores, isToday: boolean): HomeVM["outlook"] {
  const review = !isToday || localMinutes(ctx.now, ctx.timeZone) >= REVIEW_FROM_MIN;
  const rec = s.recovery.value;
  const target = s.target ? `${Math.round(s.target[0])} - ${pct(s.target[1])}` : null;
  const parts: string[] = [];
  if (!review) {
    if (rec != null) parts.push(`Your Recovery is ${Math.round(rec)}%, ${recoveryBand(rec)}.`);
    if (target) parts.push(`Today’s Strain Target is ${target}.`);
    const main = row?.sleep?.main;
    const need = nightNeedMin(row?.sleep);
    if (main && need) parts.push(`You slept ${hmm(main.asleepMin)} of the ${hmm(need)} you needed.`);
  } else {
    const n = row?.activities.length ?? 0;
    const acts = n ? `, with ${n} ${n === 1 ? "activity" : "activities"}` : "";
    if (s.strain.value != null) parts.push(`Day Strain ${isToday ? "is" : "was"} ${pct(s.strain.value)}${target ? ` against a target of ${target}` : ""}${acts}.`);
    if (rec != null) parts.push(`Recovery ${isToday ? "is" : "was"} ${Math.round(rec)}%.`);
    const st = row?.stress;
    if (st && st.average != null) parts.push(`You spent ${hmm(st.highMin)} in high stress.`);
  }
  if (!parts.length) return null;
  return { kind: review ? "review" : "outlook", title: review ? "Your day in review" : "Your daily outlook", body: parts.join(" ") };
}

const RECOVERY_TITLE = { green: "Ready for strain", yellow: "A steady day", red: "Time to recover" } as const;

function insightsOf(ctx: QueryCtx, rows: Map<string, DayRow>, row: DayRow | undefined, day: string, s: Pick<DayScores, "strain" | "target">): HomeVM["insights"] {
  const out: HomeVM["insights"] = [];
  const target = s.target ? { low: s.target[0], high: s.target[1] } : null;
  const c = coach(s.strain, target, row);
  if (c && target && s.strain.value != null) {
    const v = s.strain.value;
    const red = row?.recovery?.value != null && row.recovery.value < 34;
    const title = red ? "Keep strain light" : v < target.low ? "Room for more strain" : v <= target.high ? "Reaching optimal strain" : "Past your target";
    out.push({ key: "strain", title, body: c, href: "/strain" });
  }
  const r = row?.recovery;
  if (r?.value != null) out.push({ key: "recovery", title: RECOVERY_TITLE[recoveryBand(r.value)], body: recoveryInsight(r.drivers), href: "/recovery" });
  const sl = sleepInsight(rows, day, ctx.timeZone);
  if (sl) out.push({ key: "sleep", title: "Last night’s sleep", body: sl, href: "/sleep" });
  return out;
}

async function journalWeek(ctx: QueryCtx, day: string): Promise<HomeVM["journalWeek"]> {
  const from = addDays(day, -6);
  const j = journalEntries;
  const done = new Set(
    (await ctx.db
      .selectDistinct({ day: j.day })
      .from(j)
      .where(and(eq(j.userId, ctx.userId), gte(j.day, from), lte(j.day, day)))).map((r) => r.day),
  );
  return Array.from({ length: 7 }, (_, k) => {
    const d = addDays(from, k);
    return { day: d, done: done.has(d) };
  });
}

/** Raised (or agreeing with a logged illness) counts as the illness flag. */
export const illnessRaised = (hm: DayRow["healthMonitor"]) =>
  !!hm && hm.reason === null && (hm.illness.level === "raised" || (hm.illness.level === "alreadyUnwell" && hm.illness.score >= 50 && hm.illness.signalCount >= 2));

function monitorAlert(row: DayRow | undefined): HomeVM["monitorAlert"] {
  const hm = row?.healthMonitor;
  if (!hm || hm.reason !== null) return null;
  const flagged = hm.vitals.filter(isWarning);
  const illness = illnessRaised(hm);
  if (!illness && !flagged.length) return null;
  return { kind: illness ? "illness" : "flagged", count: flagged.length, names: flagged.map((v) => VITAL_LABEL[v.key]) };
}

function monitorSummary(row: DayRow | undefined, isToday: boolean): HomeVM["monitor"] {
  const hm = row?.healthMonitor;
  if (!hm) return none(isToday ? "awaiting_sleep_sync" : "band_not_worn");
  if (hm.reason !== null) return none(nightReason(hm.reason, isToday));
  return ok({ inRange: hm.inRange, total: hm.vitals.length, flagged: hm.vitals.filter(isWarning).length, lowRhr: hm.vitals.some(isLowRhr) });
}

/** `series` is the day's stored energy_bank minute series (loadSeries), fetched by the caller alongside its other reads. */
export function energyBankVM(ctx: QueryCtx, row: DayRow | undefined, day: string, isToday: boolean, series: (number | null)[] | null): Metric<EnergyBankVM> {
  const eb = row?.energyBank;
  if (!eb) return none(isToday ? "awaiting_sleep_sync" : "band_not_worn");
  if (eb.value == null) return none(nightReason(eb.reason, isToday), row?.recovery?.nightsLeft);
  const start = dayStartOf(ctx, day);
  // From where the curve starts: midnight when it carries on from yesterday (the night's recharge shows), else wake.
  const fromM = Math.max(0, Math.floor(((eb.from ?? eb.wake) - start) / 60));
  const untilM = Math.ceil((eb.until - start) / 60);
  const curve = minutePoints(series, start, 5, fromM, untilM).filter((p) => p.v != null);
  return ok(
    {
      current: eb.value,
      startLevel: eb.startLevel,
      startAt: ms(eb.wake),
      until: ms(eb.until),
      charged: eb.charged,
      drained: eb.drained,
      curve,
      drains: eb.topDrains.map((d) => ({ label: d.label, kind: d.kind, start: ms(d.start), amount: d.amount })),
      naps: eb.naps.map((n) => ({ start: ms(n.start), end: ms(n.end) })),
    },
    eb.provisional,
  );
}

/** True once any heart rate has synced: a phone-only account (no Fitbit band) has none. */
const hasBand = async (db: Db, userId: number) =>
  (await db.select({ b: hrDays.bucket }).from(hrDays).where(eq(hrDays.userId, userId)).limit(1)).length > 0;

export const dashboardDefault = async (db: Db, userId: number): Promise<DashboardKey[]> => ((await hasBand(db, userId)) ? DASHBOARD_DEFAULT : PHONE_DEFAULT);

/** My Dashboard's chosen metrics in order. Keys no longer in the catalogue are skipped; none chosen means the default list. */
export async function dashboardKeys(db: Db, userId: number): Promise<DashboardKey[]> {
  const t = dashboardMetrics;
  const keys = (await db.select({ key: t.key }).from(t).where(eq(t.userId, userId)).orderBy(t.position)).map((r) => r.key).filter(isDashboardKey);
  return keys.length ? keys : dashboardDefault(db, userId);
}

/** Home's sections, in the person's order (Edit Home). Whatever is stored is made whole; unknown keys are dropped. */
export const homeLayout = async (db: Db, userId: number) => resolveLayout(await getPref(db, userId, "home_layout", z.unknown(), null));

/** Settings › App › Show Journal is off: no Journal tab, Home card or check-in button. */
export const journalHidden = (db: Db, userId: number) => getPref(db, userId, "journal_hidden", z.boolean(), false);

type StatSpec = Omit<KeyStat, "key" | "label" | "average" | "sd"> & { pick: (r: DayRow) => number | null | undefined };

const spec = (
  pick: StatSpec["pick"],
  metric: Metric<number>,
  unit: string | undefined,
  direction: KeyStat["direction"],
  href?: string,
  format?: KeyStat["format"],
): StatSpec => ({ pick, metric, ...(unit && { unit }), direction, ...(href && { href }), ...(format && { format }) });

/** Strength-workout minutes per day over [from, to]. */
async function strengthMinutes(ctx: QueryCtx, from: string, to: string): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const e of await exercisesBetween(ctx, from, to)) if (activityKind(e.type) === "strength") out.set(e.day, (out.get(e.day) ?? 0) + (e.endTs - e.startTs) / 60);
  return out;
}

/** A daily pick summed over the 7 days ending on the row's day; null when none of them has a value. */
const weekly = (rows: Map<string, DayRow>, pick: (r: DayRow) => number | null | undefined) => (r: DayRow) => {
  const xs = Array.from({ length: 7 }, (_, k) => rows.get(addDays(r.day, -k))).flatMap((d) => (d ? [pick(d)] : [])).filter(finite);
  return xs.length ? xs.reduce((a, b) => a + b, 0) : null;
};

function statSpecs(row: DayRow | undefined, isToday: boolean, rows: Map<string, DayRow> = new Map(), strength: Map<string, number> = new Map()): Record<DashboardKey, StatSpec> {
  const m = row?.metrics;
  const rhr = (r: DayRow) => r.rhr;
  const skin = (r: DayRow) => r.recovery?.inputs.skinTempDev ?? null;
  const skinReason = m?.nightlyTempC != null ? "calibrating" : vitalReason(row, isToday);
  const dailyReason = !row?.s1 || row.s1.hrCount === 0 ? hrReason(row?.s1 ?? null) : "no_data";
  const out = {
    hrv: spec((r) => r.metrics?.hrvMs, maybe(m?.hrvMs, vitalReason(row, isToday, true)), "ms", "up", metricHref("hrv")),
    rhr: spec(rhr, maybe(row && rhr(row), vitalReason(row, isToday)), "bpm", "down", metricHref("rhr")),
    resp: spec((r) => r.metrics?.respBpm, maybe(m?.respBpm, vitalReason(row, isToday)), "rpm", "down", metricHref("resp")),
    sleep: spec((r) => r.sleep?.performance, sleepMetric(row, isToday), "%", "up", "/sleep"),
    calories: spec((r) => r.metrics?.calories, maybe(m?.calories, dailyReason), "kcal", "neutral", metricHref("calories")),
    steps: spec((r) => r.metrics?.steps, maybe(m?.steps, dailyReason), undefined, "up", metricHref("steps")),
    spo2: spec((r) => r.metrics?.spo2Pct, maybe(m?.spo2Pct, vitalReason(row, isToday)), "%", "up", metricHref("spo2")),
    skin: spec(skin, maybe(row && skin(row), skinReason), "°C", "toward_zero", metricHref("skin")),
    stress: spec((r) => r.stress?.average, maybe(row?.stress?.average, dailyReason), undefined, "down", "/health/stress", "int"),
  } as Record<DashboardKey, StatSpec>;
  // The reference app's rows (dashboard-customize-*, dashboard-tiles-new-metrics*); each opens its Trend View, or its screen where it has none.
  const sleepMain = (r: DayRow) => r.sleep?.main;
  const restorative = (r: DayRow) => {
    const s = sleepMain(r);
    return s?.deepMin != null && s.remMin != null ? s.deepMin + s.remMin : null;
  };
  const night: ReasonCode = sleepMetric(row, isToday).reason ?? "no_data";
  const scored = (pick: StatSpec["pick"], reason: ReasonCode, unit: string | undefined, direction: KeyStat["direction"], href: string, format?: KeyStat["format"]) =>
    spec(pick, maybe(row && pick(row), reason), unit, direction, href, format);
  const strengthDay = (r: DayRow) => (worn(r) || strength.has(r.day) ? (strength.get(r.day) ?? 0) : null);
  const lean = (r: DayRow) => (r.metrics?.weightKg != null && r.metrics.bodyFatPct != null ? r.metrics.weightKg * (1 - r.metrics.bodyFatPct / 100) : null);
  Object.assign(out, {
    recovery: scored((r) => r.recovery?.value, recoveryMetric(row, isToday).reason ?? "no_data", "%", "up", trendHref("recovery"), "int"),
    consistency: scored((r) => r.sleep?.consistency, night, "%", "up", trendHref("consistency"), "int"),
    hours: scored((r) => sleepMain(r)?.asleepMin, night, "min", "up", trendHref("hours")),
    restorative_pct: scored((r) => { const x = restorative(r); const s = sleepMain(r); return x != null && s?.asleepMin ? (x / s.asleepMin) * 100 : null }, night, "%", "up", trendHref("restorative"), "int"),
    restorative: scored(restorative, night, "min", "up", trendHref("restorative")),
    debt: scored((r) => (sleepMain(r) ? r.sleep!.debtMin : null), night, "min", "down", "/sleep"),
    strain: scored((r) => dayStrainOf(r.s1), dailyReason, "%", "neutral", trendHref("strain"), "int"),
    zones13: scored(weekly(rows, zoneSum(0, 3)), dailyReason, "min", "up", trendHref("zones13")),
    zones45: scored(weekly(rows, zoneSum(3, 5)), dailyReason, "min", "up", trendHref("zones45")),
    zones_all: scored(weekly(rows, zoneSum(0, 5)), dailyReason, "min", "up", "/strain"),
    strength: scored(weekly(rows, strengthDay), dailyReason, "min", "up", trendHref("strength")),
    // Fitbit's VO2 max, else Pulse's estimate (provisional), as the Fitness page shows it.
    vo2max: spec((r) => vo2Of(r)?.value, maybe(row && vo2Of(row)?.value, "no_data", !!(row && vo2Of(row)?.estimate)), "ml/kg/min", "up", "/health/fitness", "decimal1"),
    lean_mass: scored(lean, "no_data", "kg", "neutral", metricHref("weight"), "decimal1"),
  } satisfies Record<ScoredKey, StatSpec>);
  for (const b of BODY_METRICS) {
    const pick = (r: DayRow) => (b.key === "weight" ? r.metrics?.weightKg : r.metrics?.bodyFatPct);
    out[b.key] = spec(pick, maybe(row && pick(row), "no_data"), b.unit, b.direction, b.href, b.format);
  }
  for (const e of EXTRA_METRICS as readonly ExtraMetric[])
    out[e.key as ExtraKey] = spec((r) => r.extra[e.key as ExtraKey], maybe(row?.extra[e.key as ExtraKey], "no_data"), e.unit, e.direction, metricHref(e.key), e.format);
  return out;
}

export function keyStats(rows: Map<string, DayRow>, day: string, isToday: boolean, keys: DashboardKey[], strength?: Map<string, number>): KeyStat[] {
  const specs = statSpecs(rows.get(day), isToday, rows, strength);
  return keys.map((key) => {
    const { pick, ...s } = specs[key];
    const { mean, sd } = priorStats(rows, day, pick);
    return { key, label: DASHBOARD_LABEL[key], ...s, average: mean, ...(sd !== undefined && { sd }) };
  });
}

/** Catalogue metrics with no value on `day` or in the 30 days before it: the editor marks them "No data yet". */
function emptyKeys(rows: Map<string, DayRow>, day: string, isToday: boolean): DashboardKey[] {
  const specs = statSpecs(rows.get(day), isToday, rows);
  const days = Array.from({ length: 31 }, (_, k) => rows.get(addDays(day, -k))).filter((r): r is DayRow => !!r);
  return DASHBOARD_METRICS.map((m) => m.key).filter((key) => !days.some((r) => finite(specs[key].pick(r))));
}

/** Phone-only activity leads Home when no band heart rate was recorded. */
function phoneDay(rows: Map<string, DayRow>, day: string, isToday: boolean): KeyStat[] | null {
  const row = rows.get(day);
  if (!row || (row.s1 && row.s1.hrCount > 0)) return null;
  // Calories alone is Google's resting-burn estimate, there with or without a phone: it needs movement too.
  if (!row.metrics?.steps && !row.extra.distance && !row.activities.length) return null;
  const stats = keyStats(rows, day, isToday, PHONE_STATS).filter((s) => s.metric.value !== null);
  return stats.length ? stats : null;
}

export async function latestReport(ctx: QueryCtx, kind: "week" | "month") {
  const pattern = kind === "week" ? "____-W__" : "____-__";
  const rows = await ctx.db
    .select({ period: reports.period, data: reports.data })
    .from(reports)
    .where(and(eq(reports.userId, ctx.userId), like(reports.period, pattern)))
    .orderBy(desc(reports.period))
    .limit(3);
  for (const r of rows) {
    const d = r.data as { partial: boolean; start: string; end: string; days: number };
    if (!d.partial && d.days > 0) return { period: r.period, start: d.start, end: d.end };
  }
  return null;
}

/** What the Add and Start Activity sheets read: today's Strain Target and the kinds of the last 30 days' workouts, newest first. */
export async function activityLogContext(ctx: QueryCtx): Promise<{ strainTarget: [number, number] | null; recent: ActivityKind[] }> {
  const today = todayOf(ctx);
  const [rows, recent] = await Promise.all([loadDays(ctx, today, today), exercisesBetween(ctx, addDays(today, -30), today)]);
  const t = rows.get(today)?.strainTarget;
  const kinds = [...recent].sort((a, b) => b.startTs - a.startTs).map((e) => activityKind(e.type));
  return { strainTarget: t?.reason === null ? [t.low, t.high] : null, recent: [...new Set(kinds)] };
}
