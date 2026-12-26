import { GOAL_META } from "@/lib/goals"
import { formatValue, isSymbolUnit, NBSP } from "@/lib/format"
import { dayHref } from "@/lib/url"
import type { GoalRow, GoalsVM, GoalsWeek } from "@/server/queries/goals"
import { EmptyState } from "@/components/shells/EmptyState"
import { SectionShell } from "@/components/shells/SectionShell"
import { ASIDE, goalColor, goalIcon, GOALS_SETTINGS, TargetRow, WeekDots } from "./TargetRow"

const DONE = { dir: "up", tone: "good" } as const
/** A goal with no value on the day is left out rather than drawn as "--" on an empty bar. */
const shown = (vm: GoalsVM) => vm.goals.filter((g) => g.value !== null)

function texts(g: GoalRow) {
  const { unit, format } = GOAL_META[g.key]
  const suffix = unit ? `${isSymbolUnit(unit) ? "" : NBSP}${unit}` : ""
  return { value: formatValue(format, g.value), target: `${formatValue(format, g.target)}${suffix}`, pct: `${Math.floor(g.progress * 100)}%` }
}

/** The week's Active Zone Minutes as a row ("96 of 150 min"); with `dots`, a dot per day under it. */
function WeekRow({ week, day, dots }: { week: GoalsWeek; day: string; dots?: boolean }) {
  const total = formatValue("grouped", week.total)
  const target = formatValue("grouped", week.target)
  return (
    <div>
      <TargetRow
        icon={goalIcon("azm")}
        label={GOAL_META.azm.label}
        caption="This week, Monday to Sunday"
        value={total}
        of={`of ${target}${NBSP}min`}
        mark={week.done ? DONE : null}
        spoken={`Active Zone Minutes this week: ${total} of ${target} minutes${week.done ? ", reached" : ""}`}
      />
      {dots && <WeekDots days={week.days} current={day} label={`Active Zone Minutes, days at the daily goal: ${week.days.filter((d) => d.met).length} of 7`} />}
    </div>
  )
}

const Empty = () => <EmptyState body="No goals switched on." action={{ label: "Set goals", href: GOALS_SETTINGS }} />

/** Strain's goals card: how many are done, a row per goal with a value, then the week's Active Zone Minutes. */
export function GoalsCard({ vm, today }: { vm: GoalsVM; today: string }) {
  const title = vm.isToday ? "Today’s goals" : "Goals"
  if (!vm.goals.length)
    return (
      <SectionShell variant="card" level={2} title={title}>
        <Empty />
      </SectionShell>
    )
  const rows = shown(vm)
  if (!rows.length && !vm.week) return null
  return (
    <SectionShell variant="card" level={2} title={title} href={dayHref("/goals", vm.day, today)} aside={rows.length > 0 && <span className={ASIDE}>{`${rows.filter((g) => g.done).length} of ${rows.length} done`}</span>}>
      <div className="divide-y divide-border">
        {rows.map((g) => {
          const t = texts(g)
          const { short, label } = GOAL_META[g.key]
          return (
            <TargetRow
              key={g.key}
              icon={goalIcon(g.key)}
              label={short}
              value={t.value}
              of={`of ${t.target}`}
              mark={g.done ? DONE : null}
              bar={{ value: g.progress, color: goalColor(g.key), text: t.pct }}
              spoken={`${label}: ${t.value} of ${t.target}${g.done ? ", reached" : g.partial ? ", so far today" : ""}`}
            />
          )
        })}
        {vm.week && <WeekRow week={vm.week} day={vm.day} />}
      </div>
    </SectionShell>
  )
}

/** How a goal stands: reached and its streak, a streak still on the line, or how many of the last 7 days met it. */
function standing(g: GoalRow) {
  if (g.done) return g.streak > 1 ? `Reached · ${g.streak}-day streak` : "Reached"
  return g.streak > 0 ? `${g.streak}-day streak on the line` : `Met ${g.history.filter((h) => h.done).length} of the last 7 days`
}

/** The Goals page's list: every goal with a value, its standing and its last 7 days, then the week's Active Zone Minutes. */
export function GoalsList({ vm, today }: { vm: GoalsVM; today: string }) {
  const rows = shown(vm)
  if (!vm.goals.length) return <Empty />
  if (!rows.length && !vm.week) return <EmptyState body="No data for your goals on this day." />
  return (
    <div className="divide-y divide-border">
      {rows.map((g) => {
        const t = texts(g)
        const { label, href } = GOAL_META[g.key]
        const met = g.history.filter((h) => h.done).length
        return (
          <div key={g.key}>
            <TargetRow
              icon={goalIcon(g.key)}
              label={label}
              value={t.value}
              of={`of ${t.target}`}
              mark={g.done ? DONE : null}
              bar={{ value: g.progress, color: goalColor(g.key), text: t.pct }}
              caption={standing(g)}
              href={dayHref(href, vm.day, today)}
              spoken={`${label}: ${t.value} of ${t.target}, ${t.pct}. ${standing(g)}`}
            />
            <WeekDots days={g.history.map((h) => ({ day: h.day, met: h.done }))} current={vm.day} label={`${label}, last 7 days: met ${met} of 7`} />
          </div>
        )
      })}
      {vm.week && <WeekRow week={vm.week} day={vm.day} dots />}
    </div>
  )
}
