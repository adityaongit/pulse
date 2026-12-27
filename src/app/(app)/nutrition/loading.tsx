import { MACRO_LABEL, MACROS } from "@/lib/nutrition"
import { ColumnChartSkeleton } from "@/components/charts/ColumnChart"
import { KeyStatRowSkeleton } from "@/components/metrics/KeyStatRow"
import { CAPTION, LABEL } from "@/components/metrics/primitives"
import { ScoreDialSkeleton } from "@/components/metrics/ScoreDial"
import { DetailShell } from "@/components/shells/DetailShell"
import { SectionShell } from "@/components/shells/SectionShell"
import { Card } from "@/components/ui/card"
import { Skeleton, SkeletonText } from "@/components/ui/skeleton"

/** Nutrition loading (spec §5.19): the calorie dial, the three macros, today's food, then the cards that are always there. */
export default function Loading() {
  return (
    <DetailShell
      loading
      title="Nutrition"
      backHref="/health"
      notch
      hero={<ScoreDialSkeleton variant="stat" size="lg" label="kcal" />}
      summary={
        <Card aria-hidden className="gap-4 px-4 py-4 ring-0">
          <div className="flex flex-col items-center gap-1">
            <SkeletonText className={`${LABEL} w-24`} />
            <SkeletonText className="w-28 text-[15px] leading-[22px]" />
            <SkeletonText className={`${CAPTION} w-40`} />
          </div>
          <div className="grid grid-cols-3 divide-x divide-border">
            {(["protein", "carbs", "fat"] as const).map((k) => (
              <div key={k} className="flex min-w-0 flex-col items-center gap-1">
                <ScoreDialSkeleton variant="stat" size="sm" label={MACRO_LABEL[k]} />
                <SkeletonText className={`${CAPTION} w-10`} />
              </div>
            ))}
          </div>
        </Card>
      }
      primary={
        <SectionShell variant="section" title="Today’s food">
          <Skeleton aria-hidden className="h-24 w-full rounded-2xl" />
        </SectionShell>
      }
      secondary={[
        <SectionShell key="targets" variant="card" level={2} title="Daily targets">
          <div aria-hidden className="divide-y divide-border">
            {MACROS.map((k) => (
              <KeyStatRowSkeleton key={k} variant="row" label={MACRO_LABEL[k]} />
            ))}
          </div>
        </SectionShell>,
        <SectionShell key="history" variant="card" level={2} title="Day by day">
          <ColumnChartSkeleton />
        </SectionShell>,
      ]}
    />
  )
}
