// A report's Performance Assessment: the period's stored days against the period before it and the person's weekly
// targets, in words. The scoring is pure (assessPeriod in src/core/algorithms/reports.ts), and its focus codes become
// sentences here. Computed on read, so the stored reports are unchanged.
import { assessPeriod, type Assessment, type AssessKey, type AssessmentDay, type FocusItem } from "@/core/algorithms/reports";
import type { PlanSettings } from "@/core/algorithms/weeklyPlan";
import { formatValue, hmm, NBSP, type FormatKey } from "@/lib/format";
import { PLAN_META } from "@/lib/weeklyPlan";
import { type DayRow, dayStrainOf, type ExerciseRow, finite, none, ok } from "./common";
import type { KeyStat, PerformanceVM, ReportChange } from "./types";
import { planDays } from "./weeklyPlan";

type Kind = "week" | "month";

/** The core's focus codes in words; `{x}` is a param. */
const FOCUS: Record<string, string> = {
  declineRecovery: "Your Recovery fell {points}; save hard sessions for green days and go easier on red ones.",
  declineSleepPerf: "Your Sleep Performance dropped {points}; give yourself a full sleep window and protect it.",
  declineHrv: "Your HRV fell {ms} ms; lean on sleep, easy days and less late alcohol until it climbs back.",
  declineRhr: "Your resting heart rate rose {bpm} bpm; that can mean fatigue, stress or a bug coming, so keep a few days easy.",
  declineSlept: "You slept {less} less a night; aim to get to bed {earlier} earlier.",
  declineConsistency: "Your sleep consistency dropped {points}; aim for the same bedtime ±30 min, weekends included.",
  declineZone13: "Your moderate minutes fell by {min} a week; a couple of brisk 30-minute walks would win them back.",
  declineZone45: "Your vigorous minutes fell by {min} a week; one interval session would win them back.",
  declineStrength: "You fit in fewer strength sessions; aim for {sessions} a week.",
  declineSteps: "Your steps fell by {steps} a day; a 15-minute walk adds about 1,500.",
  gapSlept: "You slept {slept} a night against a need of {need}; going to bed {earlier} earlier would close the gap.",
  gapConsistency: "Your sleep consistency averaged {value}%; aim for the same bedtime and wake time, ±30 min, every day.",
  gapZone13: "You averaged {value} moderate minutes a week against {target}; add {walks}.",
  gapZone45: "You averaged {value} vigorous minutes a week against {target}; one interval session adds about 20.",
  gapStrength: "You averaged {strengthSessions} a week against {target}; put the next one in your calendar.",
  gapSteps: "Your steps averaged {value} a day against {target}; a 15-minute walk adds about 1,500.",
  riseRecoveryUp: "Your Recovery rose {points} from {period}; keep doing what you’re doing.",
  riseRecoveryDown: "Your Recovery fell {points} from {period}; go easier until it climbs back.",
  riseSleepPerfUp: "Your Sleep Performance rose {points} from {period}; keep doing what you’re doing.",
  riseSleepPerfDown: "Your Sleep Performance fell {points} from {period}; protect a full sleep window.",
  riseHrvUp: "Your HRV rose {value} ms from {period}; keep doing what you’re doing.",
  riseHrvDown: "Your HRV fell {value} ms from {period}; lean on sleep and easy days.",
  riseRhrUp: "Your resting heart rate rose {value} bpm from {period}; keep a few days easy.",
  riseRhrDown: "Your resting heart rate fell {value} bpm from {period}; keep doing what you’re doing.",
  riseSleptUp: "Your sleep rose {value} from {period}; keep doing what you’re doing.",
  riseSleptDown: "Your sleep fell {value} from {period}; aim to get to bed earlier.",
  riseConsistencyUp: "Your sleep consistency rose {points} from {period}; keep doing what you’re doing.",
  riseConsistencyDown: "Your sleep consistency fell {points} from {period}; keep the same bedtime, weekends included.",
  riseZone13Up: "Your moderate minutes rose {value} min a week from {period}; keep doing what you’re doing.",
  riseZone13Down: "Your moderate minutes fell {value} min a week from {period}; a brisk walk or two wins them back.",
  riseZone45Up: "Your vigorous minutes rose {value} min a week from {period}; keep doing what you’re doing.",
  riseZone45Down: "Your vigorous minutes fell {value} min a week from {period}; one interval session wins them back.",
  riseStrengthUp: "Your strength sessions rose {sessions} a week from {period}; keep doing what you’re doing.",
  riseStrengthDown: "Your strength sessions fell {sessions} a week from {period}; put the next one in your calendar.",
  riseStepsUp: "Your steps rose {value} a day from {period}; keep doing what you’re doing.",
  riseStepsDown: "Your steps fell {value} a day from {period}; a 15-minute walk adds about 1,500.",
  earlyWeek: "Only {days} into this week so far: too early to call a trend.",
  earlyMonth: "Only {days} into this month so far: too early to call a trend.",
  prevThinWeek: "Last week had only {days} of data, so the changes are rough, not a trend.",
  prevThinMonth: "Last month had only {days} of data, so the changes are rough, not a trend.",
  steadyWeek: "A steady week: nothing moved much from last week.",
  steadyMonth: "A steady month: nothing moved much from last month.",
};
/** Params that are a count of something: "1 point", "3 strength sessions". */
const NOUN: Record<string, string> = { points: "point", sessions: "session", strengthSessions: "strength session", walks: "brisk 30-minute walk", days: "day" };

export function focusText(f: FocusItem, kind: Kind): string {
  return FOCUS[f.code].replace(/\{(\w+)\}/g, (_, k: string) => {
    if (k === "period") return `last ${kind}`;
    const v = f.params[k];
    return NOUN[k] ? `${v} ${NOUN[k]}${v === 1 ? "" : "s"}` : String(v);
  });
}

/** How each metric is named and how its change prints. */
const CHANGE: Record<AssessKey, { label: string; format: FormatKey; unit?: string }> = {
  recovery: { label: "Recovery", format: "signedInt", unit: "%" },
  strain: { label: "Day strain", format: "signedInt", unit: "%" },
  sleepPerf: { label: "Sleep performance", format: "signedInt", unit: "%" },
  hrv: { label: "Heart rate variability", format: "signedInt", unit: `${NBSP}ms` },
  rhr: { label: "Resting heart rate", format: "signedInt", unit: `${NBSP}bpm` },
  slept: { label: "Hours slept", format: "duration" },
  consistency: { label: "Sleep consistency", format: "signedInt", unit: "%" },
  zone13: { label: "Moderate activity", format: "signedInt", unit: " min a week" },
  zone45: { label: "Vigorous activity", format: "signedInt", unit: " min a week" },
  strength: { label: "Strength sessions", format: "signed1", unit: " a week" },
  steps: { label: "Daily steps", format: "grouped" },
};

function changeOf({ key, delta }: Assessment["improved"][number], better: boolean): ReportChange {
  const { label, format, unit = "" } = CHANGE[key];
  const d = delta!;
  const signed = format === "duration" || format === "grouped";
  return { key, label, text: `${signed ? (d > 0 ? "+" : "−") : ""}${formatValue(format, signed ? Math.abs(d) : d)}${unit}`, better };
}

/** The stored days from `prevStart` as the assessment reads them, split at `start` into the period and the one before. */
function assessmentDays(rows: Map<string, DayRow>, exs: readonly ExerciseRow[], start: string, minSessionMin: number): [AssessmentDay[], AssessmentDay[]] {
  const days = planDays(rows, exs, minSessionMin).map((p): AssessmentDay => {
    const r = rows.get(p.day)!;
    return {
      ...p,
      recovery: r.recovery?.value ?? null,
      strain: dayStrainOf(r.s1),
      sleepPerf: r.sleep?.performance ?? null,
      hrv: r.metrics?.hrvMs ?? null,
      rhr: r.rhr,
    };
  });
  return [days.filter((d) => d.day >= start), days.filter((d) => d.day < start)];
}

const metric = (v: number | null) => (finite(v) ? ok(v) : none<number>("no_data"));

/** `rows` and `exs` run from the period before's first day to the period's last. */
export function performanceOf(rows: Map<string, DayRow>, exs: readonly ExerciseRow[], start: string, kind: Kind, plan: PlanSettings): PerformanceVM {
  const { targets: t, enabled } = plan;
  const [cur, prev] = assessmentDays(rows, exs, start, plan.minSessionMin);
  const a = assessPeriod(cur, prev, kind, t);
  const s = a.stats;
  const vs = (key: AssessKey, unit: string | undefined, format: FormatKey, caption?: string): KeyStat => ({
    key,
    label: CHANGE[key].label,
    metric: metric(s[key].value),
    ...(unit && { unit }),
    average: s[key].previous,
    direction: "up",
    format,
    ...(caption && { caption }),
  });
  // A whole number of sessions a week prints without its ".0" when the period before does too.
  const whole = [s.strength.value, s.strength.previous].every((v) => v === null || Math.abs(v - Math.round(v)) < 0.05);
  const { sleptMin, needMin, nightsMet, nights } = a.sleep;
  const covered = sleptMin === null || needMin === null ? undefined : sleptMin >= needMin ? "You covered your need on average" : `${hmm(needMin - sleptMin)} short a night on average`;
  // Runs and workouts are the period's own count; the weekly target only names a week's.
  const count = (days: AssessmentDay[], k: "runs" | "workouts") => (days.length ? days.reduce((n, d) => n + ((k === "runs" ? d.runSessions : d.workoutSessions) ?? 0), 0) : null);
  const sessions = (["runs", "workouts"] as const)
    .filter((k) => enabled[k])
    .map((k): KeyStat => ({ key: k, label: PLAN_META[k].label, metric: metric(count(cur, k)), average: count(prev, k), direction: "up", format: "int", ...(kind === "week" && { caption: `A week · target ${t[k]}` }) }));
  return {
    focus: a.focus.map((f) => focusText(f, kind)),
    changes: [...a.improved.map((x) => changeOf(x, true)), ...a.declined.map((x) => changeOf(x, false))],
    sleep: [
      vs("slept", undefined, "duration", needMin === null ? undefined : `Need ${hmm(needMin)} a night`),
      { key: "nightsMet", label: "Nights at sleep need", metric: nights ? ok(nightsMet) : none("no_data"), ...(nights > 0 && { unit: `of ${nights}` }), average: null, direction: "none", format: "int", ...(covered && { caption: covered }) },
      vs("consistency", "%", "int", `Target ${t.consistency}%`),
    ],
    activity: [
      vs("zone13", "min", "grouped", `Zones 1-3 a week · target ${t.zone13}`),
      vs("zone45", "min", "grouped", `Zones 4-5 a week · target ${t.zone45}`),
      vs("strength", undefined, whole ? "int" : "decimal1", `A week · target ${t.strength}`),
      vs("steps", undefined, "grouped", `Target ${formatValue("grouped", t.steps)} a day`),
      ...sessions,
    ],
  };
}
