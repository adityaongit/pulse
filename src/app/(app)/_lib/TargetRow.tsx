import Link from "next/link"
import { Activity, CalendarCheck, ChevronRight, Dumbbell, Flame, Footprints, HeartPulse, Moon } from "lucide-react"
import type { PlanKey } from "@/core/algorithms/weeklyPlan"
import type { DeltaDir, Tone } from "@/lib/bands"
import type { GoalKey } from "@/lib/goals"
import { cn } from "@/lib/utils"
import { ACTIVITY_ICON } from "@/components/metrics/activityIcon"
import { CAPTION, DeltaMark, LABEL } from "@/components/metrics/primitives"
import { SkeletonText } from "@/components/ui/skeleton"
import { STAT_ICON } from "./view"

export const GOALS_SETTINGS = "/settings?s=goals"
/** The count beside a card's title ("3 of 7 done"). */
export const ASIDE = "font-numeric text-[13px] leading-4 font-bold text-foreground-secondary tabular-nums"

export const goalIcon = (key: GoalKey) => (key === "sleep" ? <Moon /> : STAT_ICON[key])
/** A goal's colour by family: activity Strain's blue, sleep Sleep's, water the recovery blue. */
export const goalColor = (key: GoalKey) => (key === "sleep" ? "var(--sleep)" : key === "water" ? "var(--recovery-blue)" : "var(--strain)")

const RunIcon = ACTIVITY_ICON.run
export const PLAN_ICON: Record<PlanKey, React.ReactNode> = {
  zone13: <HeartPulse />,
  zone45: <Flame />,
  strength: <Dumbbell />,
  runs: <RunIcon />,
  workouts: <Activity />,
  steps: <Footprints />,
  consistency: <CalendarCheck />,
  sleepNeed: <Moon />,
}
/** A weekly target's colour: training Strain's blue, steps the activity chart's, sleep Sleep's. */
export const planColor = (key: PlanKey) => (key === "consistency" || key === "sleepNeed" ? "var(--sleep)" : key === "steps" ? "var(--chart-1)" : "var(--strain)")

const ICON_BOX = "grid size-5 shrink-0 place-items-center text-muted-foreground [&_svg]:size-5 [&_svg]:stroke-[1.75]"
const VALUE = "font-numeric text-xl leading-6 font-bold tabular-nums"

/** `tick`: where an even pace would be, on [0, 1]. `text`: after the bar (a percent, a status word). */
type Bar = { value: number; color: string; tick?: number | null; text?: string }

/** ZoneBars' bar: a solid fill on a hatched track, with an optional pace tick. */
function BarLine({ value, color, tick, text }: Bar) {
  return (
    <span className="mt-1.5 flex items-center gap-2">
      <span className="relative h-3 min-w-0 flex-1 rounded-[2px] bg-(image:--pattern-hatch)">
        <span className="absolute inset-y-0 left-0 rounded-[2px]" style={{ width: `${value * 100}%`, background: color }} />
        {tick != null && tick > 0 && tick < 1 && <span className="absolute -inset-y-0.5 w-0.5 -translate-x-1/2 rounded-full bg-foreground/60" style={{ left: `${tick * 100}%` }} />}
      </span>
      {text && <span className={cn(CAPTION, "shrink-0 font-numeric tabular-nums")}>{text}</span>}
    </span>
  )
}

export type TargetRowProps = {
  icon: React.ReactNode
  label: string
  value: string
  /** "of 150 min". */
  of: string
  mark: { dir: DeltaDir; tone: Tone } | null
  /** The whole row in words. */
  spoken: string
  bar?: Bar
  /** Under the bar (or the label, without one). */
  caption?: string
  href?: string
}

/** One goal or weekly target: KeyStatRow's row with a bar under the label and the target under the value. */
export function TargetRow({ icon, label, value, of, mark, spoken, bar, caption, href }: TargetRowProps) {
  const body = (
    <>
      <span className="sr-only">{spoken}</span>
      <span aria-hidden className="contents">
        <span className={ICON_BOX}>{icon}</span>
        <span className="min-w-0 flex-1">
          <span className={cn(LABEL, "block text-balance")}>{label}</span>
          {bar && <BarLine {...bar} />}
          {caption && <span className={cn(CAPTION, "mt-1 block text-pretty")}>{caption}</span>}
        </span>
        <span className="grid shrink-0 grid-cols-[auto_8px] items-center gap-x-2 text-right">
          <span className={VALUE}>{value}</span>
          {mark ? <DeltaMark {...mark} /> : <span />}
          <span className="font-numeric text-[13px] leading-4 font-medium text-muted-foreground tabular-nums">{of}</span>
        </span>
        {href && <ChevronRight className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />}
      </span>
    </>
  )
  const row = "flex min-h-14 items-center gap-3 py-2"
  return href ? (
    <Link
      href={href}
      className={cn(
        row,
        "relative isolate outline-none before:absolute before:-inset-x-2 before:inset-y-0.5 before:-z-1 before:rounded-lg before:transition-[background-color] before:duration-150 hover:before:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 active:before:bg-accent"
      )}
    >
      {body}
    </Link>
  ) : (
    <div className={row}>{body}</div>
  )
}

export function TargetRowSkeleton() {
  return (
    <div aria-hidden className="flex min-h-14 items-center gap-3 py-2">
      <span className={ICON_BOX} />
      <span className="min-w-0 flex-1">
        <SkeletonText className={cn(LABEL, "w-24")} />
        <span className="mt-1.5 block h-3 rounded-[2px] bg-(image:--pattern-hatch)" />
      </span>
      <SkeletonText className={cn(VALUE, "w-[5ch]")} />
    </div>
  )
}

/** Seven small grey dots under day letters: filled on the days that met their share; `current`'s letter in ink. */
export function WeekDots({ days, current, label }: { days: { day: string; met: boolean }[]; current: string; label: string }) {
  return (
    <div role="img" aria-label={label} className="ml-8 grid grid-cols-7 pb-3">
      {days.map((d) => (
        <span key={d.day} className="flex flex-col items-center gap-1">
          <span className={cn("text-[10px] leading-3 font-semibold", d.day === current ? "text-foreground" : "text-muted-foreground")}>{"SMTWTFS"[new Date(`${d.day}T00:00:00Z`).getUTCDay()]}</span>
          <span className={cn("size-2 rounded-full", d.met ? "bg-foreground-secondary" : "ring-1 ring-border ring-inset")} />
        </span>
      ))}
    </div>
  )
}
