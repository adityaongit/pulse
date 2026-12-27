"use client"

import { Bar, CartesianGrid, Cell, ComposedChart, ReferenceLine, XAxis, YAxis } from "recharts"
import { DATA_COLORS } from "@/lib/bands"
import { formatValue } from "@/lib/format"
import { ZONE_TOKEN, type BalanceZone } from "@/lib/nutrition"
import { ChartTooltip, ChartTooltipContent } from "@/components/ui/chart"
import { AXIS, BAR_CURSOR, ChartFigure, GRID, gutterLabel, labelGutter, TOOLTIP_CLASS, TooltipLine, useSeriesAnimation } from "./ChartFrame"

/** A side with no data is null and draws no bar. */
export type BalanceBar = { label: string; title: string; kcalIn: number | null; kcalOut: number | null; zone: BalanceZone | null }

const OUT = "color-mix(in srgb, var(--foreground) 28%, transparent)"
const inFill = (d: BalanceBar) => DATA_COLORS[ZONE_TOKEN[d.zone ?? "in"]].css
const kcal = (v: number | null) => (v === null ? "no data" : `${formatValue("grouped", v)} kcal`)

/** Days of calories in (coloured by zone) beside calories out (grey), with the daily goal dashed. */
export function CalorieBalanceChart({ summary, data, goal }: { summary: string; data: BalanceBar[]; goal: number }) {
  const anim = useSeriesAnimation()
  return (
    <ChartFigure summary={summary} config={{ kcalIn: { label: "Calories in" }, kcalOut: { label: "Calories out" } }} className="h-44">
      <ComposedChart data={data} accessibilityLayer margin={{ top: 8, right: labelGutter(["Goal"], 12), bottom: 0, left: 12 }} barGap={2}>
        <CartesianGrid {...GRID} />
        <XAxis dataKey="label" {...AXIS} interval={0} />
        <YAxis hide domain={[0, (max: number) => Math.max(max, goal)]} />
        <ReferenceLine y={goal} stroke="var(--chart-cursor)" strokeDasharray="3 3" label={gutterLabel("Goal")} />
        <ChartTooltip
          isAnimationActive={false}
          cursor={BAR_CURSOR}
          content={
            <ChartTooltipContent
              className={TOOLTIP_CLASS}
              hideIndicator
              labelFormatter={(_, payload) => (payload?.[0]?.payload as BalanceBar | undefined)?.title ?? ""}
              formatter={(_, name, item) => {
                const d = item.payload as BalanceBar
                return name === "kcalIn" ? <TooltipLine color={inFill(d)}>In: {kcal(d.kcalIn)}</TooltipLine> : <TooltipLine color={OUT}>Out: {kcal(d.kcalOut)}</TooltipLine>
              }}
            />
          }
        />
        <Bar dataKey="kcalIn" radius={[4, 4, 0, 0]} maxBarSize={18} {...anim}>
          {data.map((d) => (
            <Cell key={d.title} fill={inFill(d)} />
          ))}
        </Bar>
        <Bar dataKey="kcalOut" fill={OUT} radius={[4, 4, 0, 0]} maxBarSize={18} {...anim} />
      </ComposedChart>
    </ChartFigure>
  )
}
