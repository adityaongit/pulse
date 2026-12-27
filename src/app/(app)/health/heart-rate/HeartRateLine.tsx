import type { HealthHubVM } from "@/server/queries/types"
import { CAPTION, ValueUnit } from "@/components/metrics/primitives"
import { Sparkline } from "@/components/metrics/Sparkline"
import { Skeleton, SkeletonText } from "@/components/ui/skeleton"
import { LastReading } from "./LiveHeartRate"

const BPM = "font-numeric text-4xl leading-10 font-bold tracking-[-0.01em]"

/** The body of Home's and Health's heart-rate cards: the newest reading, how old it is, and the half hour that ends there. */
export function HeartRateLine({ hr }: { hr: NonNullable<HealthHubVM["heartRate"]> }) {
  return (
    <div className="flex items-center gap-4">
      <div className="shrink-0 space-y-1">
        <ValueUnit value={String(hr.bpm)} unit="bpm" className={`${BPM} block`} />
        <LastReading t={hr.t} />
      </div>
      <Sparkline values={hr.recent} color="var(--strain)" caption="Last 30 min" className="h-14 min-w-0 flex-1" />
    </div>
  )
}

export function HeartRateLineSkeleton() {
  return (
    <div aria-hidden className="flex items-center gap-4">
      <div className="shrink-0 space-y-1">
        <SkeletonText className={`${BPM} w-[4ch]`} />
        <SkeletonText className={`${CAPTION} w-28`} />
      </div>
      <Skeleton className="h-14 min-w-0 flex-1 rounded-lg bg-muted/60" />
    </div>
  )
}
