import { Rabbit, Turtle } from "lucide-react"
import { cn } from "@/lib/utils"
import { AGE_LABEL, formatValue, MISSING } from "@/lib/format"
import { getHealthspan } from "@/server/queries/health"
import type { HealthspanVM } from "@/server/queries/types"
import { TrendChart } from "@/components/charts/TrendChart"
import { InsightCard } from "@/components/metrics/InsightCard"
import { TickScale } from "@/components/metrics/TickScale"
import { AgeOrb } from "@/components/metrics/AgeOrb"
import { DetailShell } from "@/components/shells/DetailShell"
import { EmptyState } from "@/components/shells/EmptyState"
import { SectionShell } from "@/components/shells/SectionShell"
import { ContributorCard } from "./ContributorCard"
import { FirstAge } from "./FirstAge"
import { pageDay, type SearchParams } from "../../_lib/day"
import { CAPTION } from "@/components/metrics/primitives"

export const metadata = { title: "Healthspan" }

const INFO = {
  title: "About Healthspan",
  body: (
    <p>
      {AGE_LABEL} estimates how old your body behaves, from eight habits and vitals over the 28 days up to the latest Sunday. Pace of Aging is
      your {AGE_LABEL} divided by your age: 1.0x means they match, below 1.0x is slower, above 1.0x faster. Both are estimates for personal insight, not a
      medical assessment.
    </p>
  ),
}

/** The one glow in the app (spec §2.6, docs/design/orb.md): the Pulse Age orb. `compact`: the collapsed header's 108 px orb. */
function Orb({ vm, compact }: { vm: HealthspanVM; compact?: boolean }) {
  const r = vm.result.value
  if (compact)
    // Hangs 8 px below the stats' centre line, about 30 px past the band, as in [latest-healthspan-collapsed-2].
    return (
      <div className="translate-y-2">
        <AgeOrb compact age={r?.pulseAge ?? null} deltaYears={r?.deltaYears ?? null} reason={vm.result.reason} />
      </div>
    )
  return (
    <div className="flex flex-col items-center gap-3">
      <AgeOrb age={r?.pulseAge ?? null} deltaYears={r?.deltaYears ?? null} provisional={vm.result.provisional} reason={vm.result.reason} size={300} />
      <p className={cn(CAPTION, "text-center tabular-nums")}>
        {r ? `Your age: ${formatValue("decimal1", vm.age)}` : "Healthspan needs 20 days of data."}
      </p>
      {r && vm.result.provisional && <p className={cn(CAPTION, "text-center")}>Pulse Age firms up as more of its inputs come in.</p>}
    </div>
  )
}

const PLAN_TARGET: Record<HealthspanVM["plan"][number]["key"], (target: number) => string> = {
  steps: (t) => `${formatValue("grouped", t)} steps per day`,
  sleepHours: (t) => `${formatValue("decimal1", t)} hours of sleep per night`,
  cardio: (t) => `${t} cardio minutes per week`,
  strength: (t) => `${t} minutes of strength training per week`,
}

/** What reaching each habit's target would do to Pulse Age, the most reachable first. */
function WhatIfPlan({ items }: { items: HealthspanVM["plan"] }) {
  return (
    <SectionShell variant="card" title="What-if plan" className="xl:col-span-2">
      <p className={cn(CAPTION, "max-w-[65ch] text-pretty")}>
        Each target shows how your estimated Pulse Age would change if you averaged it. The order combines that change with how often you reached the target in
        this 28-day window.
      </p>
      <ul className="mt-3 divide-y divide-border">
        {items.map((it) => (
          <li key={it.key} className="flex items-start justify-between gap-4 py-3 last:pb-0">
            <div className="min-w-0 space-y-0.5">
              <p className="text-[15px] leading-5 font-semibold">{PLAN_TARGET[it.key](it.target)}</p>
              <p className={cn(CAPTION, "tabular-nums")}>
                {it.key === "steps" || it.key === "sleepHours"
                  ? `Reached on ${it.reached} of ${it.observed} recorded days`
                  : `Reached in ${it.reached} of ${it.observed} weeks with complete records`}
              </p>
            </div>
            <p className="shrink-0 font-numeric text-[17px] leading-5 font-bold text-optimal-text tabular-nums">−{formatValue("decimal2", it.benefitYears)} yr</p>
          </li>
        ))}
      </ul>
    </SectionShell>
  )
}

/** Healthspan `/health/healthspan?d=` (spec §7.7): the ISO week containing `d`. */
export default async function HealthspanPage({ searchParams }: PageProps<"/health/healthspan">) {
  const { d, ctx } = await pageDay(searchParams as SearchParams, "/health/healthspan")
  const vm = await getHealthspan(d, ctx)
  const r = vm.result.value
  // Pace of Aging waits for 21 of the last 31 days with a Recovery.
  const pace = r && r.pace !== null ? { value: r.pace, reason: null, provisional: r.paceProvisional } : { value: null, reason: r ? ("calibrating" as const) : vm.result.reason, provisional: false }
  const hasHistory = vm.history.some((p) => p.value !== null)
  const group = (g: "sleep" | "strain" | "fitness") => vm.contributors.filter((c) => c.group === g)
  const n = vm.nextUpdateInDays
  // Collapsed header stats ([latest-healthspan-collapsed-1..5]): years younger in green, older in amber; pace in white.
  const older = !!r && r.deltaYears > 0
  const stats = {
    left: {
      value: r ? formatValue("decimal1", Math.abs(r.deltaYears)) : MISSING,
      label: older ? "Years older" : "Years younger",
      tone: r ? (older ? "warning" : "optimal") : undefined,
    },
    right: { value: r && r.pace !== null ? `${formatValue("decimal1", r.pace)}x` : MISSING, label: "Pace of aging" },
  } as const

  return (
    <DetailShell
      title="Healthspan"
      subtitle={n > 0 ? `Next update in ${n} ${n === 1 ? "day" : "days"}` : undefined}
      dateSwitcher={{ mode: "week" }}
      info={INFO}
      ground="healthspan"
      hero={<Orb vm={vm} />}
      stats={stats}
      collapse
      summary={
        // No Pulse Age yet: what it is waiting for, in place of an empty Pace of Aging.
        vm.firstAge ? (
          <FirstAge first={vm.firstAge} contributors={vm.contributors} />
        ) : (
        <SectionShell variant="card" title="Pace of Aging">
          <TickScale
            variant="marker"
            label="Pace of Aging"
            metric={pace}
            min={0.4}
            max={1.6}
            format="decimal1"
            unit="x"
            describe={r && r.pace !== null ? (r.pace < 1 ? "your body behaves younger than your age" : r.pace > 1 ? "your body behaves older than your age" : "in step with your age") : undefined}
            ends={["0.4x", "1.0x", "1.6x"]}
            leading={
              <>
                <Turtle aria-hidden strokeWidth={1.75} /> Slow
              </>
            }
            trailing={
              <>
                Fast <Rabbit aria-hidden strokeWidth={1.75} />
              </>
            }
          />
          <p className={cn(CAPTION, "mt-3")}>
            {r?.paceProvisional
              ? "Your Pulse Age divided by your age. It firms up as history builds."
              : "Your Pulse Age divided by your age."}
          </p>
        </SectionShell>
        )
      }
      insight={vm.insight && <InsightCard title={vm.insight.title} body={vm.insight.body} />}
      primary={
        // Without a Pulse Age the checklist says it all; an older week may still have a history to show.
        (r || hasHistory) && (
        <SectionShell variant="card" title={`${AGE_LABEL} history`}>
          {hasHistory ? (
            <TrendChart
              label={AGE_LABEL}
              data={{ value: vm.history.map((p) => ({ date: p.day, value: p.value })), reason: null, provisional: false }}
              format="decimal1"
              colorBy="single"
              line
              fixedRange="6m"
              reference={{ y: vm.age, label: "Your age" }}
            />
          ) : (
            <EmptyState body="History builds one week at a time." />
          )}
        </SectionShell>
        )
      }
      secondary={!r ? undefined : [
        ...(vm.plan.length ? [<WhatIfPlan key="whatIf" items={vm.plan} />] : []),
        <ContributorCard key="sleep" title="Sleep" items={group("sleep")} />,
        // Strain (4 inputs) spans two rows; Sleep (2) and Fitness (3) stack beside it on laptop (U18 HS-01), and it
        // stretches to their bottom, its rows spread evenly, so both columns end on one line (SYM6).
        <ContributorCard key="strain" title="Strain" items={group("strain")} className="xl:row-span-2" />,
        <ContributorCard key="fitness" title="Fitness" items={group("fitness")} />,
      ]}
    />
  )
}
