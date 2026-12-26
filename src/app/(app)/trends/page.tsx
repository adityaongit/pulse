import { connection } from "next/server"
import { DAY, formatDay } from "@/lib/format"
import { chartHref, RANGES, type TrendRange } from "@/lib/url"
import { userCtx } from "@/server/queries/common"
import { isLevelMetric } from "@/server/queries/metric"
import { getTrends, parseTrendMetric } from "@/server/queries/trends"
import { TrendChart } from "@/components/charts/TrendChart"
import { KeyStatRow } from "@/components/metrics/KeyStatRow"
import { DetailShell } from "@/components/shells/DetailShell"
import { ActionLink, SectionShell } from "@/components/shells/SectionShell"
import { mapMetric } from "../_lib/view"
import { MetricPicker, PERIOD, TRENDS_GRID } from "./parts"

export const metadata = { title: "Trends" }

/** Trends `/trends?metric=&r=` (More, U21): one daily metric over up to a year, each range against the one before. */
export default async function TrendsPage({ searchParams }: PageProps<"/trends">) {
  await connection()
  const sp = await searchParams
  const m = parseTrendMetric(sp.metric)
  const r = typeof sp.r === "string" && (RANGES as readonly string[]).includes(sp.r) ? sp.r : undefined
  const vm = await getTrends(m.key, await userCtx())
  // Rounded as the chip shows it, so 0.04 km reads "+0.04", not "0.00".
  const k = m.format === "decimal2" ? 100 : 10
  const deltas = Object.fromEntries(
    vm.periods.map((p) => [p.range, p.average.value === null || p.prior === null ? null : Math.round((p.average.value - p.prior) * k) / k])
  ) as Record<TrendRange, number | null>

  const records = ([["Highest", vm.records.high], ["Lowest", vm.records.low]] as const).flatMap(([label, r]) => (r ? [[label, r] as const] : []))

  return (
    <DetailShell
      title="Trends"
      primary={
        <div className="flex flex-col gap-4 xl:gap-6">
          <MetricPicker current={m.key} r={r} />
          <div className={TRENDS_GRID}>
            <SectionShell variant="card" level={2} title={m.label} aside={<ActionLink label="Explore" href={chartHref(m.key, r)} />} action={{ label: "Details", href: m.href }}>
              <TrendChart
                key={m.key}
                label={m.label}
                unit={m.unit}
                format={m.format}
                colorBy={m.colorBy}
                line={isLevelMetric(m.key)}
                direction={m.direction}
                data={mapMetric(vm.points, (ps) => ps.map((p) => ({ date: p.day, value: p.value, provisional: p.provisional })))}
                deltas={deltas}
                ranges={RANGES}
              />
            </SectionShell>
            <div className="grid gap-3 xl:gap-4">
              <SectionShell variant="card" level={2} title="Averages">
                <div className="divide-y divide-border">
                  {vm.periods.map((p) => (
                    <KeyStatRow
                      key={p.range}
                      variant="row"
                      label={PERIOD[p.range].label}
                      caption={`vs. ${PERIOD[p.range].prior}`}
                      metric={p.average}
                      unit={m.unit}
                      format={m.format}
                      average={p.prior}
                      averageLabel={PERIOD[p.range].prior}
                      direction={m.direction}
                    />
                  ))}
                </div>
              </SectionShell>
              {records.length > 0 && (
                <SectionShell variant="card" level={2} title="Personal records">
                  <div className="divide-y divide-border">
                    {records.map(([label, r]) => (
                      <KeyStatRow key={label} variant="row" label={label} caption={formatDay(r.day, DAY.full)} metric={{ value: r.value, reason: null, provisional: false }} unit={m.unit} format={m.format} direction="none" />
                    ))}
                  </div>
                </SectionShell>
              )}
            </div>
          </div>
        </div>
      }
    />
  )
}
