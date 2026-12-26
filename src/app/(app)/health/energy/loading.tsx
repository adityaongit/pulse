import { EnergyBankChartSkeleton } from "@/components/charts/EnergyBankChart"
import { InsightCardSkeleton } from "@/components/metrics/InsightCard"
import { DetailShell } from "@/components/shells/DetailShell"
import { SectionShell } from "@/components/shells/SectionShell"
import { EnergySummarySkeleton } from "../../_lib/EnergySummary"

/** Energy Bank loading: the summary, the comparison and the day's chart. */
export default function Loading() {
  return (
    <DetailShell
      loading
      title="Energy Bank"
      dateSwitcher={{ mode: "day" }}
      hero={
        <div className="w-full">
          <SectionShell variant="card" level={2} title="Energy" info={false}>
            <EnergySummarySkeleton />
          </SectionShell>
        </div>
      }
      insight={<InsightCardSkeleton title />}
      primary={
        <SectionShell variant="card" level={2} title="Through the day" info={false}>
          <EnergyBankChartSkeleton />
        </SectionShell>
      }
    />
  )
}
