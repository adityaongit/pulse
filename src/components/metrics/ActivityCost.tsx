import { Activity } from "lucide-react"
import { cn } from "@/lib/utils"
import type { DeltaDir, Tone } from "@/lib/bands"
import { formatValue } from "@/lib/format"
import { bounceText, costCaption, costNote, costSentence, costTone, costValue } from "@/server/queries/activityCost"
import type { ActivityCostEntry, ActivityCostVM, ActivityVM, DetectedItem } from "@/server/queries/types"
import { InfoCardTrigger } from "@/components/shells/InfoButton"
import { SectionShell } from "@/components/shells/SectionShell"
import { ClockSpan } from "./ClockText"
import { ACTIVITY_ICON } from "./activityIcon"
import { CAPTION, DeltaMark, LABEL } from "./primitives"
import { SaveDetected } from "./SaveDetected"
import { StatRow } from "./TrainingCards"

/** The change's direction as KeyStatRow marks it: a dip is bad, a lift good, barely any a dot. */
const MARK: Record<ReturnType<typeof costTone>, { dir: DeltaDir; tone: Tone }> = { cost: { dir: "down", tone: "bad" }, lift: { dir: "up", tone: "good" }, flat: { dir: "flat", tone: "neutral" } }

function CostValue({ e, className }: { e: ActivityCostEntry; className: string }) {
  return (
    <span className="flex shrink-0 items-center gap-2">
      <span className={cn("font-numeric font-bold tabular-nums", className)}>{costValue(e)}</span>
      <DeltaMark {...MARK[costTone(e)]} />
    </span>
  )
}

/** Activities' "Recovery cost": a row per kind with enough workouts to measure; nothing before the first one. */
export function ActivityCostList({ vm }: { vm: ActivityCostVM }) {
  const items = vm.items.filter((e) => e.reason === null)
  if (!items.length) return null
  return (
    <SectionShell variant="card" title="Recovery cost" level={2} info={{ title: "Recovery cost", body: `How your Recovery the next morning changes after each kind of workout. ${costNote(vm)}` }}>
      <ul className="divide-y divide-border">
        {items.map((e) => {
          const Icon = ACTIVITY_ICON[e.kind]
          return (
            <li key={e.kind} className="flex min-h-14 items-center gap-3 py-2">
              <Icon aria-hidden className="size-5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
              <span className="min-w-0 flex-1">
                <span className={cn(LABEL, "block")}>{e.name}</span>
                <span className={cn(CAPTION, "mt-0.5 block text-pretty")}>{costCaption(e, vm.minSessions)}</span>
              </span>
              <CostValue e={e} className="text-xl leading-6" />
            </li>
          )
        })}
      </ul>
    </SectionShell>
  )
}

/** Activity's card: this kind's cost, the morning after this workout, and what it is measured against. */
export function ActivityCostCard({ cost, className }: { cost: NonNullable<ActivityVM["cost"]>; className?: string }) {
  const e = cost.item
  return (
    <SectionShell variant="card" title="Recovery cost" level={2} className={className} info={{ title: "Recovery cost", body: `${costSentence(e, cost)} ${costNote(cost)}` }}>
      <CostValue e={e} className="text-4xl leading-10" />
      <p className={cn(CAPTION, "mt-1")}>Next-morning Recovery</p>
      <ul className="mt-3 divide-y divide-border">
        {cost.nextMorning !== null && <StatRow label="Recovery after this one" value={formatValue("int", cost.nextMorning)} unit="%" />}
        {/* Only a dip has a bounce-back. */}
        {costTone(e) === "cost" && <StatRow label="Typical bounce-back" value={bounceText(e)} word />}
        {cost.baseline !== null && <StatRow label={cost.baselineKind === "rest" ? "Rest-day Recovery" : "Average Recovery"} value={formatValue("int", cost.baseline)} unit="%" />}
      </ul>
    </SectionShell>
  )
}

/** A detected activity among the day's rows: the timeline row's shape with a dashed chip; it opens a note, not a screen. */
export function DetectedRow({ item, timeZone }: { item: DetectedItem; timeZone?: string }) {
  const Icon = item.kind === "cardio" ? Activity : ACTIVITY_ICON[item.kind]
  return (
    <InfoCardTrigger
      info={{
        title: "Detected activity",
        body: (
          <>
            <p>10 minutes or more of raised heart rate with no workout recorded, labelled from your steps. It is shown for reference and adds nothing to your scores.</p>
            <SaveDetected item={item} />
          </>
        ),
      }}
      className="flex h-14 w-full items-center gap-3 rounded-lg bg-secondary pr-3 pl-1.5 text-left transition-[background-color,scale] duration-150 ease-standard outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-[0.96]"
    >
      <span aria-hidden className="grid h-11 w-21 shrink-0 place-items-center rounded-md border-[1.5px] border-dashed border-strain text-strain-text">
        <Icon className="size-4" strokeWidth={1.75} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] leading-5 font-bold tracking-[0.1em] text-foreground-secondary uppercase">Detected</span>
        <span className="block text-xs leading-4 font-medium text-pretty text-muted-foreground">
          {item.label} · {item.avgHr} bpm{item.steps ? ` · ${formatValue("grouped", item.steps)} steps` : ""}
        </span>
      </span>
      <span className="shrink-0 text-right font-numeric text-xs leading-4 font-medium text-foreground-secondary tabular-nums">
        <span className="block">
          <ClockSpan at={item.start} timeZone={timeZone} />
        </span>
        <span className="block">
          <ClockSpan at={item.end} timeZone={timeZone} />
        </span>
      </span>
    </InfoCardTrigger>
  )
}
