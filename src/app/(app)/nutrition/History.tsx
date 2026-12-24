"use client"

import * as React from "react"
import { DAY, formatDay } from "@/lib/format"
import type { NutritionVM } from "@/server/queries/nutrition"
import { ColumnChart } from "@/components/charts/ColumnChart"
import { SEGMENT_ITEM, SEGMENT_TRACK } from "@/components/metrics/primitives"
import { EmptyState } from "@/components/shells/EmptyState"

const CHARTS = [
  { key: "protein", label: "Protein", unit: "g", format: "int" },
  { key: "kcal", label: "Calories", unit: "kcal", format: "grouped" },
] as const

/** Day by day: 30 days of protein or calories against the target. */
export function History({ history, targets, today }: Pick<NutritionVM, "history" | "targets" | "today">) {
  const [chart, setChart] = React.useState<(typeof CHARTS)[number]>(CHARTS[0])
  const data = history.map((h) => ({ label: h.day.slice(8), title: formatDay(h.day, DAY.short), value: h[chart.key], highlight: h.day === today }))
  return (
    <div className="flex flex-col gap-3">
      <div role="group" aria-label="Chart" className={SEGMENT_TRACK}>
        {CHARTS.map((c) => (
          <button key={c.key} type="button" aria-pressed={c === chart} data-state={c === chart ? "on" : "off"} onClick={() => setChart(c)} className={`${SEGMENT_ITEM} flex-1`}>
            {c.label}
          </button>
        ))}
      </div>
      {data.some((d) => d.value !== null) ? (
        <ColumnChart summary={`Daily ${chart.label.toLowerCase()}, last 30 days`} data={data} format={chart.format} unit={chart.unit} tickEvery={7} reference={{ y: targets[chart.key].value, label: "Target" }} />
      ) : (
        <EmptyState body="No food logged in the last 30 days." />
      )}
    </div>
  )
}
