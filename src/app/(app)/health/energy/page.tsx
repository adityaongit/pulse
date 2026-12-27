import { Bed, Dumbbell, Footprints, HeartPulse, Moon, Wind, type LucideIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import { clock, formatValue } from "@/lib/format"
import { type EnergyDetailVM, getEnergy } from "@/server/queries/energy"
import { EnergyBankChart } from "@/components/charts/EnergyBankChart"
import { InsightCard } from "@/components/metrics/InsightCard"
import { MetricTags } from "@/components/metrics/primitives"
import { ReasonPlaceholder } from "@/components/metrics/ReasonPlaceholder"
import { DetailShell } from "@/components/shells/DetailShell"
import { MetricState } from "@/components/shells/MetricState"
import { SectionShell } from "@/components/shells/SectionShell"
import { pageDay, type SearchParams } from "../../_lib/day"
import { EnergySummary } from "../../_lib/EnergySummary"
import { ENERGY_INFO } from "../../_lib/info"
import { energySeries } from "../../_lib/view"

export const metadata = { title: "Energy Bank" }

const INFO = {
  title: ENERGY_INFO.title,
  body: (
    <>
      {ENERGY_INFO.body}
      <p>Provisional means it is based on a short history while your baselines fill in. It firms up as more days arrive.</p>
    </>
  ),
}

const DRAIN_ICON: Record<EnergyDetailVM["drains"][number]["kind"], LucideIcon> = { workout: Dumbbell, activity: Footprints, stress: HeartPulse }
const CHARGE: Record<EnergyDetailVM["charges"][number]["kind"], { icon: LucideIcon; title: string }> = {
  sleep: { icon: Bed, title: "Sleep" },
  nap: { icon: Moon, title: "Nap" },
  calm: { icon: Wind, title: "Calm time" },
}

/** One row of Charged by or Biggest drains: what and when, and the change in percent (the level's own unit). */
function Row({ icon: Icon, title, detail, amount }: { icon: LucideIcon; title: string; detail: string; amount: number }) {
  return (
    <li className="flex min-h-14 items-center gap-3 py-2">
      <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-secondary text-foreground-secondary">
        <Icon className="size-[18px]" strokeWidth={1.75} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] leading-5 font-medium">{title}</p>
        <p className="truncate text-[13px] leading-[18px] text-muted-foreground tabular-nums">{detail}</p>
      </div>
      <p className={cn("font-numeric text-lg leading-6 font-bold tabular-nums", amount > 0 ? "text-optimal-text" : "text-warning-text")}>{formatValue("signedInt", amount)}%</p>
    </li>
  )
}

/** Three percent either way is "about usual". */
const usualTitle = (diff: number) => (Math.abs(diff) < 3 ? "About usual" : `${formatValue("int", Math.abs(diff))}% ${diff > 0 ? "above" : "below"} usual`)

/** Energy Bank `/health/energy?d=`: the level, the day's chart, what charged it and what drained it most. */
export default async function EnergyPage({ searchParams }: PageProps<"/health/energy">) {
  const { d, timeZone, timeFormat, ctx } = await pageDay(searchParams as SearchParams, "/health/energy")
  const vm = await getEnergy(d, ctx)
  const span = (a: number, b: number) => `${clock(a, timeZone, timeFormat)} – ${clock(b, timeZone, timeFormat)}`
  return (
    <DetailShell
      title="Energy Bank"
      dateSwitcher={{ mode: "day" }}
      info={INFO}
      hero={
        <div className="w-full">
          <SectionShell variant="card" level={2} title="Energy" info={false} aside={vm.bank.value && vm.bank.provisional ? <MetricTags provisional /> : undefined}>
            <MetricState metric={vm.bank} skeleton={null} renderReason={(r, meta) => <ReasonPlaceholder reason={r} nightsLeft={meta.nightsLeft} size="md" />}>
              {(eb) => <EnergySummary eb={eb} timeZone={timeZone} timeFormat={timeFormat} />}
            </MetricState>
          </SectionShell>
        </div>
      }
      insight={vm.versusUsual !== null && <InsightCard title={usualTitle(vm.versusUsual)} body={vm.isToday ? "Compared with this hour on your recent days." : "Compared with how the days before it ended."} />}
      primary={
        vm.bank.value && (
          <SectionShell variant="card" level={2} title="Through the day" info={false}>
            <EnergyBankChart data={{ value: energySeries(vm.bank.value), reason: null, provisional: false }} />
          </SectionShell>
        )
      }
      secondary={[
        vm.charges.length > 0 && (
          <SectionShell key="charged" variant="card" level={2} title="Charged by" info={false}>
            <ul className="divide-y divide-border">
              {vm.charges.map((c) => (
                <Row key={`${c.kind}-${c.start}`} {...CHARGE[c.kind]} detail={c.start !== null && c.end !== null ? span(c.start, c.end) : "Through the day"} amount={c.amount} />
              ))}
            </ul>
          </SectionShell>
        ),
        vm.drains.length > 0 && (
          <SectionShell key="drains" variant="card" level={2} title="Biggest drains" info={false}>
            <ul className="divide-y divide-border">
              {vm.drains.map((x) => (
                <Row key={x.start} icon={DRAIN_ICON[x.kind]} title={x.label} detail={span(x.start, x.end)} amount={-x.amount} />
              ))}
            </ul>
          </SectionShell>
        ),
      ].filter((x) => !!x)}
    />
  )
}
