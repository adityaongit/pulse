// Energy Bank's summary, shared by Home's and Health's cards and the detail page: the level on its meter, where the day
// started, the day's chart (Home only) and what was charged and drained.
import { clock, formatValue, type TimeFormat } from "@/lib/format"
import { cn } from "@/lib/utils"
import type { EnergyBankVM } from "@/server/queries/types"
import { EnergyBankChart, EnergyBankChartSkeleton } from "@/components/charts/EnergyBankChart"
import { TickScale, TickScaleSkeleton } from "@/components/metrics/TickScale"
import { Skeleton, SkeletonText } from "@/components/ui/skeleton"
import { CAPTION, energySeries, LABEL } from "./view"

const NUM = "font-numeric tabular-nums"

export function EnergySummary({ eb, timeZone, timeFormat, chart }: { eb: EnergyBankVM; timeZone: string; timeFormat: TimeFormat; chart?: boolean }) {
  return (
    <div className="flex flex-1 flex-col gap-4">
      <div className="space-y-1.5">
        <TickScale variant="meter" label="Energy" metric={{ value: eb.current, reason: null, provisional: false }} min={0} max={100} format="int" unit="%" />
        <p className={CAPTION}>
          Woke at <span className={NUM}>{clock(eb.startAt, timeZone, timeFormat)}</span> with <span className={NUM}>{formatValue("int", eb.startLevel)}%</span>
        </p>
      </div>
      {chart && <EnergyBankChart grow data={{ value: energySeries(eb), reason: null, provisional: false }} />}
      <div className="mt-auto grid grid-cols-2 gap-3">
        <MiniStat label="Charged" value={`${formatValue("signedInt", eb.charged)}%`} className="text-optimal-text" />
        <MiniStat label="Drained" value={`${formatValue("signedInt", -Math.abs(eb.drained))}%`} className="text-warning-text" />
      </div>
    </div>
  )
}

export function EnergySummarySkeleton({ chart }: { chart?: boolean }) {
  return (
    <div aria-hidden className="flex flex-1 flex-col gap-4">
      <div className="space-y-1.5">
        <TickScaleSkeleton />
        <SkeletonText className={`${CAPTION} w-32`} />
      </div>
      {chart && <EnergyBankChartSkeleton />}
      <div className="mt-auto grid grid-cols-2 gap-3">
        <Skeleton className="h-[68px] rounded-lg" />
        <Skeleton className="h-[68px] rounded-lg" />
      </div>
    </div>
  )
}

function MiniStat({ label, value, className }: { label: string; value: string; className: string }) {
  return (
    <div className="rounded-lg bg-secondary p-3">
      <p className={cn(LABEL, "text-muted-foreground")}>{label}</p>
      <p className={cn("mt-1 font-numeric text-xl leading-6 font-bold tabular-nums", className)}>{value}</p>
    </div>
  )
}
