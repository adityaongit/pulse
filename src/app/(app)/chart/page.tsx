import { DetailShell } from "@/components/shells/DetailShell"
import { CHART_GROUPS, CHART_METRICS, chartDef, getChartDay, getChartSeries } from "@/server/queries/chart"
import { pageDay, type SearchParams } from "../_lib/day"
import { ChartExplorer } from "./ChartExplorer"
import { DAY_COMPARE, dayCompareView, NO_COMPARE, parseRange } from "./model"

export const metadata = { title: "Explore" }

/**
 * The chart explorer `/chart?metric=&r=&d=&compare=`: one metric over its whole history or, for the metrics with a day of
 * their own, one day minute by minute, with a second metric on its own axis. The range is only a window on the data
 * already sent, so changing it stays in the browser; the metric, the day and the compare come back here.
 */
export default async function ChartPage({ searchParams }: PageProps<"/chart">) {
  const { d, today, ctx } = await pageDay(searchParams as SearchParams, "/chart")
  const sp = await searchParams
  const def = chartDef(sp.metric) ?? CHART_METRICS[0]
  const view = parseRange(sp.r, !!def.day) === "day" ? def.day! : null
  const other = chartDef(sp.compare)
  const picked = other && other.key !== def.key ? other : null
  // Daily: any other metric. A day: another view on the same clock, by default the day's heart rate ("none" turns it off).
  const cmpView = view && dayCompareView(view, sp.compare === NO_COMPARE ? NO_COMPARE : (picked?.day ?? null))
  const cmp = view ? chartDef(DAY_COMPARE.find((x) => x.view === cmpView)?.key) : picked
  const [series, cmpSeries, day, cmpDay] = await Promise.all([
    view ? null : getChartSeries(def.key, ctx),
    view || !cmp ? null : getChartSeries(cmp.key, ctx),
    view && getChartDay(view, d, ctx),
    cmpView && getChartDay(cmpView, d, ctx),
  ])

  return (
    <DetailShell
      title="Explore"
      dateSwitcher={view ? { mode: "day" } : undefined}
      primary={<ChartExplorer groups={CHART_GROUPS} def={def} cmp={cmp} series={series} cmpSeries={cmpSeries} day={day} cmpDay={cmpDay} d={d} today={today} />}
    />
  )
}
