import type { PlanItem } from "@/core/algorithms/weeklyPlan"
import { DAY, formatDay } from "@/lib/format"
import { dayHref } from "@/lib/url"
import { cn } from "@/lib/utils"
import { PLAN_META, PLAN_STATUS, planCaption, planTargetText, planValueText } from "@/lib/weeklyPlan"
import type { WeeklyPlanVM } from "@/server/queries/weeklyPlan"
import { CAPTION } from "@/components/metrics/primitives"
import { EmptyState } from "@/components/shells/EmptyState"
import { SectionShell } from "@/components/shells/SectionShell"
import { ASIDE, GOALS_SETTINGS, PLAN_ICON, planColor, TargetRow } from "./TargetRow"

/** A target with no data this week is left out rather than drawn as "--". */
const shown = (vm: WeeklyPlanVM) => vm.items.filter((it) => it.value !== null)
/** "4 of 6 on track": targets done or on pace, of those shown. */
export const onTrackText = (vm: WeeklyPlanVM) => {
  const items = shown(vm)
  return `${items.filter((it) => it.status === "done" || it.status === "on_pace").length} of ${items.length} on track`
}
export const weekTitle = (vm: WeeklyPlanVM) => (vm.isCurrentWeek ? "This week" : `Week of ${formatDay(vm.monday, DAY.monthDay)}`)

const Empty = () => <EmptyState body="No weekly targets switched on." action={{ label: "Set weekly targets", href: GOALS_SETTINGS }} />

function Streak({ weeks }: { weeks: number }) {
  return weeks > 0 && <p className={cn(CAPTION, "pb-1")}>{weeks === 1 ? "Every target met last week" : `Every target met ${weeks} weeks running`}</p>
}

const rowProps = (it: PlanItem) => ({
  icon: PLAN_ICON[it.key],
  value: planValueText(it),
  of: planTargetText(it),
  mark: PLAN_STATUS[it.status].mark,
  bar: {
    value: it.progress,
    color: planColor(it.key),
    // Where an even pace would be by now; none once the target is done or missed.
    tick: it.expected !== null && it.status !== "done" && it.status !== "missed" ? Math.min(1, it.expected / it.target) : null,
  },
})

/** Strain's Weekly plan card: how many targets are on track, the plan's streak and a row per target. */
export function WeeklyPlanCard({ vm, today }: { vm: WeeklyPlanVM; today: string }) {
  if (!vm.items.length)
    return (
      <SectionShell variant="card" level={2} title="Weekly plan">
        <Empty />
      </SectionShell>
    )
  const items = shown(vm)
  if (!items.length) return null
  const title = weekTitle(vm)
  return (
    <SectionShell
      variant="card"
      level={2}
      title={`Weekly plan · ${title[0].toLowerCase()}${title.slice(1)}`}
      href={dayHref("/weekly-plan", vm.day, today)}
      aside={<span className={ASIDE}>{onTrackText(vm)}</span>}
    >
      <Streak weeks={vm.planStreak.current} />
      <div className="divide-y divide-border">
        {items.map((it) => {
          const p = rowProps(it)
          const { word } = PLAN_STATUS[it.status]
          return <TargetRow key={it.key} {...p} label={PLAN_META[it.key].short} bar={{ ...p.bar, text: word }} spoken={`${PLAN_META[it.key].label}: ${p.value} ${p.of}, ${word}`} />
        })}
      </div>
    </SectionShell>
  )
}

/** The Weekly plan page's list: each target with what is left and its streak, linking to the habit's own screen. */
export function WeeklyPlanList({ vm, today }: { vm: WeeklyPlanVM; today: string }) {
  const items = shown(vm)
  if (!vm.items.length) return <Empty />
  if (!items.length) return <EmptyState body={vm.isCurrentWeek ? "No data yet this week." : "No data for this week."} />
  return (
    <>
      <Streak weeks={vm.planStreak.current} />
      <div className="divide-y divide-border">
        {items.map((it) => {
          const p = rowProps(it)
          const { label, href } = PLAN_META[it.key]
          return <TargetRow key={it.key} {...p} label={label} caption={planCaption(it)} href={dayHref(href, vm.day, today)} spoken={`${label}: ${p.value} ${p.of}. ${planCaption(it)}`} />
        })}
      </div>
    </>
  )
}
