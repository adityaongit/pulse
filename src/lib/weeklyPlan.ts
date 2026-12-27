// The Weekly plan's words and links, for the server and the browser: what each target is called, what it counts, how it
// stands and what is left. The model itself is src/core/algorithms/weeklyPlan.ts.
import type { PlanError, PlanItem, PlanKey, PlanStatus } from "@/core/algorithms/weeklyPlan";
import type { DeltaDir, Tone } from "@/lib/bands";
import { formatValue, MISSING, NBSP, type FormatKey } from "@/lib/format";
import { metricHref } from "@/lib/url";

export type PlanMeta = {
  label: string;
  /** A short name ("Moderate"), for the card. */
  short: string;
  /** Inside the target's box ("min", "sessions"). */
  unit: string;
  format: FormatKey;
  /** The habit's own screen. */
  href: string;
  /** The evidence behind the default, for the settings card's (i). */
  hint: string;
};

export const PLAN_META: Record<PlanKey, PlanMeta> = {
  zone13: { label: "Moderate activity", short: "Moderate", unit: "min", format: "grouped", href: "/strain#zones", hint: "WHO: 150-300 minutes a week. Zones 1-3, from 50% of your max heart rate, a brisk walk." },
  zone45: { label: "Vigorous activity", short: "Vigorous", unit: "min", format: "grouped", href: "/strain#zones", hint: "WHO: 75-150 minutes a week, or mix them with moderate minutes." },
  strength: { label: "Strength sessions", short: "Strength", unit: "sessions", format: "int", href: "/activities", hint: "Strength, weights, HIIT or calisthenics workouts. WHO: 2 or more days a week." },
  runs: { label: "Runs", short: "Runs", unit: "sessions", format: "int", href: "/activities", hint: "Runs you record or import. Shorter ones, like a few auto-detected minutes, don’t count." },
  workouts: { label: "Workouts", short: "Workouts", unit: "sessions", format: "int", href: "/activities", hint: "Workouts of any kind you record or import. Shorter ones don’t count." },
  steps: { label: "Daily steps", short: "Steps", unit: "steps", format: "grouped", href: metricHref("steps"), hint: "Your daily average over the week. The benefit levels off around 8,000 to 10,000 steps a day (Paluch 2022)." },
  consistency: { label: "Sleep consistency", short: "Consistency", unit: "%", format: "int", href: "/sleep#consistency", hint: "Your sleep consistency over the last 7 nights. 80% and up is optimal." },
  sleepNeed: { label: "Sleep need met", short: "Sleep need", unit: "nights", format: "int", href: "/sleep#need", hint: "Nights you sleep the need Pulse sets for that night." },
};

/** Each status's word and its mark, as KeyStatRow marks a value: done up and good, behind and missed down and bad, on pace a grey dot. */
export const PLAN_STATUS: Record<PlanStatus, { word: string; mark: { dir: DeltaDir; tone: Tone } | null }> = {
  done: { word: "Done", mark: { dir: "up", tone: "good" } },
  on_pace: { word: "On pace", mark: { dir: "flat", tone: "neutral" } },
  behind: { word: "Behind", mark: { dir: "down", tone: "bad" } },
  missed: { word: "Missed", mark: { dir: "down", tone: "bad" } },
  no_data: { word: "No data", mark: null },
};

type Row = Pick<PlanItem, "key" | "value" | "target" | "status" | "expected" | "streak">;

const count = (n: number, one: string, many = `${one}s`) => `${formatValue("grouped", n)}${NBSP}${n === 1 ? one : many}`;

/** The week's value so far: "80", "7,500", "--". */
export const planValueText = (it: Pick<Row, "key" | "value">) => (it.value === null ? MISSING : formatValue(PLAN_META[it.key].format, it.value));

/** "of 150 min", "of 2 sessions", "of 8,000", "of 80%", "of 5 nights". */
export function planTargetText({ key, target }: Pick<Row, "key" | "target">): string {
  switch (key) {
    case "zone13":
    case "zone45":
      return `of ${formatValue("grouped", target)}${NBSP}min`;
    case "strength":
    case "runs":
    case "workouts":
      return `of ${count(target, "session")}`;
    case "sleepNeed":
      return `of ${count(target, "night")}`;
    default:
      return `of ${formatValue("grouped", target)}${key === "consistency" ? "%" : ""}`;
  }
}

/** What is left to the target, in the target's words: "70 min", "1 session", "500 steps a day", "2 points", "3 nights". */
function leftText(key: PlanKey, amount: number): string {
  const n = Math.ceil(amount);
  switch (key) {
    case "zone13":
    case "zone45":
      return `${formatValue("grouped", n)}${NBSP}min`;
    case "strength":
    case "runs":
    case "workouts":
      return count(n, "session");
    case "steps":
      return `${count(n, "step")} a day`;
    case "consistency":
      return count(n, "point");
    case "sleepNeed":
      return count(n, "night");
  }
}

/** The line under a target: how it stands, what is left, and its streak of weeks. */
export function planCaption(it: Row): string {
  const n = it.streak.current;
  const left = leftText(it.key, it.value === null ? it.target : Math.max(0, it.target - it.value));
  switch (it.status) {
    case "done":
      return n > 1 ? `Done · ${n}-week streak` : "Done this week";
    case "on_pace":
      return n > 0 ? `${left} to go · ${n}-week streak on the line` : `On pace · ${left} to go`;
    case "behind":
      // Totals: how far under an even pace; averages and counts: how far from the target.
      if ((it.key === "zone13" || it.key === "zone45") && it.expected !== null) return `${leftText(it.key, it.expected - (it.value ?? 0))} behind pace`;
      return `${left} ${it.key === "steps" || it.key === "consistency" ? "short" : "to go"}`;
    case "missed":
      return it.streak.longest > 1 ? `Missed · best run ${it.streak.longest} weeks` : "Missed this week";
    case "no_data":
      return "No data yet";
  }
}

/** The model's error codes as the words under a field. */
export const planErrorText = (e: PlanError): string =>
  e.code === "between" ? `Between ${e.params!.low} and ${e.params!.high}` : e.code === "wholeOnly" ? "Whole numbers only" : "Enter a number";
