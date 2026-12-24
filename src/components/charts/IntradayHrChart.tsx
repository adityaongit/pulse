"use client"

import * as React from "react"
import { Activity, Moon, PersonStanding } from "lucide-react"
import { Area, AreaChart, CartesianGrid, ReferenceArea, ReferenceLine, XAxis, YAxis } from "recharts"
import { DATA_COLORS, ZONE_COLOR } from "@/lib/bands"
import { bandColor } from "@/lib/charts"
import { clockTicks, hourTicks, paddedDomain } from "@/lib/charts"
import { useClock, useOptionalShellCalendar } from "@/components/shells/ShellStatus"
import type { Metric } from "@/lib/reasons"
import { ChartTooltip, ChartTooltipContent } from "@/components/ui/chart"
import { Skeleton } from "@/components/ui/skeleton"
import { EmptyState } from "@/components/shells/EmptyState"
import { MetricState } from "@/components/shells/MetricState"
import { ReasonPlaceholder } from "@/components/metrics/ReasonPlaceholder"
import { AXIS, BandGradient, bandPaint, ChartFigure, FadeGradient, GlowDot, GRID, LINE_CURSOR, TOOLTIP_CLASS, TooltipLine, useSeriesAnimation, type Band } from "./ChartFrame"
import { useZoneFocus } from "./ZoneFocus"
import { selectedWindow, zoomTickMinutes, type TimeWindow } from "./hrZoom"

/** A marked stretch on an intraday chart. `label` is the short name: "Run", "Ride", "Strength", "Sleep", "Nap". */
export type ChartSpan = { kind: "workout" | "sleep"; start: number; end: number; label: string }
export type HrZone = { zone: number; label: string; min: number; max: number }

export type HrSeries = {
  /** Per-minute heart rate (epoch ms); null is a gap, never interpolated. */
  points: { t: number; bpm: number | null }[]
  zones?: HrZone[]
  spans?: ChartSpan[]
  /** Today only: the dashed "now" line. */
  now?: number
}

export type IntradayHrChartProps = {
  data: Metric<HrSeries> | null | undefined
  /** `day`: 200 px with 6-hourly ticks. `activity`: 180 px for one workout window. */
  variant?: "day" | "activity"
}

const SPAN_COLOR = { workout: "var(--strain)", sleep: "var(--sleep)" } as const

/**
 * A marked stretch's header: a 2 px accent along its top edge, and an icon with its name centred above it (WHOOP's day
 * chart). `iconOnly`: the Stress Monitor's moon and walker, drawn over even a narrow stretch (dashboard-tiles-new-metrics).
 */
function SpanMark({ viewBox, kind, text, iconOnly }: { viewBox?: { x?: number; y?: number; width?: number }; kind: ChartSpan["kind"]; text: string; iconOnly?: boolean }) {
  const { x = 0, y = 0, width = 0 } = viewBox ?? {}
  const Icon = kind === "sleep" ? Moon : iconOnly ? PersonStanding : Activity
  if (iconOnly)
    return (
      <g pointerEvents="none">
        <rect x={x} y={y} width={width} height={2} fill={SPAN_COLOR[kind]} />
        <Icon x={x + width / 2 - 7} y={y - 18} width={14} height={14} color="var(--foreground)" strokeWidth={2} />
      </g>
    )
  const w = 14 + Math.ceil(text.length * 6.2)
  // A header stays inside its own stretch, so back-to-back spans never overprint: the name when it fits, else the icon alone.
  const named = width >= w
  const left = named ? x + width / 2 - w / 2 : x + width / 2 - 5.5
  return (
    <g pointerEvents="none">
      <rect x={x} y={y} width={width} height={2} fill={SPAN_COLOR[kind]} />
      {width >= 11 && <Icon x={left} y={y - 15} width={11} height={11} color={SPAN_COLOR[kind]} strokeWidth={2.25} />}
      {named && (
        <text x={left + 14} y={y - 9.5} dy="0.35em" fontSize={11} fontWeight={600} fill="var(--foreground-secondary)">
          {text}
        </text>
      )}
    </g>
  )
}

/** Each marked stretch shaded, with its header along the top. */
export function spanAreas(spans: ChartSpan[] | undefined, iconOnly = false, yAxisId?: string) {
  return (spans ?? []).map((s) => (
    <ReferenceArea
      key={`${s.kind}-${s.start}`}
      yAxisId={yAxisId}
      x1={s.start}
      x2={s.end}
      fill={s.kind === "workout" ? "var(--strain-deep)" : "var(--sleep)"}
      fillOpacity={s.kind === "workout" ? 0.12 : 0.08}
      ifOverflow="hidden"
      label={({ viewBox }: { viewBox?: { x?: number; y?: number; width?: number } }) => <SpanMark viewBox={viewBox} kind={s.kind} text={s.label} iconOnly={iconOnly} />}
    />
  ))
}

/** Bands for colouring heart rate by zone, ascending; under the first zone the line stays neutral. */
export const zoneBands = (zones: HrZone[]): Band[] => [
  { from: 0, color: "var(--foreground-secondary)" },
  ...[...zones].sort((a, b) => a.min - b.min).map((z) => ({ from: z.min, color: DATA_COLORS[ZONE_COLOR[z.zone] ?? "strain"].css })),
]

/**
 * The zones on the bpm axis: a 4 px colour strip along the plot's right edge at each zone's height, labelled Z1-Z5.
 * Only the part of a zone inside the y domain is drawn, so zones the heart rate never reached don't appear.
 * (A ruler under the plot read as stretches of time.)
 */
export function zoneStrips(zones: HrZone[] | undefined, domain: [number, number], yAxisId?: string) {
  return (zones ?? []).flatMap((z) => {
    const lo = Math.max(z.min, domain[0])
    const hi = Math.min(z.max, domain[1])
    if (hi <= lo) return []
    const color = DATA_COLORS[ZONE_COLOR[z.zone] ?? "strain"].css
    return [
      <ReferenceArea
        key={`zone-${z.zone}`}
        yAxisId={yAxisId}
        y1={lo}
        y2={hi}
        fill="transparent"
        ifOverflow="visible"
        label={({ viewBox }: { viewBox?: { x?: number; y?: number; width?: number; height?: number } }) => {
          const { x = 0, y = 0, width = 0, height = 0 } = viewBox ?? {}
          return (
            <g pointerEvents="none">
              <rect x={x + width + 3} y={y + 0.5} width={4} height={Math.max(0, height - 1)} rx={2} fill={color} />
              {height >= 11 && (
                <text x={x + width + 11} y={y + height / 2} dy="0.35em" fontSize={10} fontWeight={700} fill={color}>
                  Z{z.zone}
                </text>
              )}
            </g>
          )
        }}
      />,
    ]
  })
}

/** The bpm axis' width. */
const Y_AXIS = 32
/** A finger held this long before it moves reads values off the chart instead of selecting a range. */
const HOLD_MS = 250
const ZOOM_PILL = "absolute top-0 rounded-full bg-secondary px-2.5 py-1 font-numeric text-xs leading-4 font-bold text-foreground tabular-nums"

/**
 * Drag across the plot, by mouse or finger, to pick a time range; `select` runs with the drag's two x positions (px from
 * the plot's box) as it moves, and once more on release. A vertical drag stays a scroll: the box is `touch-action: pan-y`,
 * so the browser cancels the pointer. Recharts keeps hearing the same moves, so its tooltip works throughout.
 */
function useDragSelect(select: (drag: { a: number; b: number } | null, width: number, done: boolean) => void) {
  const live = React.useRef<AbortController | null>(null)
  React.useEffect(() => () => live.current?.abort(), [])
  return (e: React.PointerEvent<HTMLElement>) => {
    live.current?.abort()
    if (!e.isPrimary || e.button !== 0) return select(null, 0, false)
    const box = e.currentTarget.getBoundingClientRect()
    const { pointerId, clientX, timeStamp } = e
    const { signal } = (live.current = new AbortController())
    const a = clientX - box.left
    let moving = false
    const on = (type: string, fn: (ev: PointerEvent) => void) =>
      addEventListener(type, (ev) => (ev as PointerEvent).pointerId === pointerId && fn(ev as PointerEvent), { signal })
    const stop = (drag: { a: number; b: number } | null) => {
      live.current?.abort()
      select(drag, box.width, true)
    }
    on("pointermove", (ev) => {
      if (!moving && Math.abs(ev.clientX - clientX) < 8) return
      if (!moving && ev.pointerType === "touch" && ev.timeStamp - timeStamp > HOLD_MS) return stop(null)
      moving = true
      select({ a, b: ev.clientX - box.left }, box.width, false)
    })
    on("pointerup", (ev) => stop(moving ? { a, b: ev.clientX - box.left } : null))
    on("pointercancel", () => stop(null))
  }
}

function Chart({ hr: all, variant }: { hr: HrSeries; variant: "day" | "activity" }) {
  const tz = useOptionalShellCalendar()?.timeZone
  const at = useClock()
  const anim = useSeriesAnimation()
  const id = React.useId().replace(/:/g, "")
  const bounds: TimeWindow = { start: all.points[0]?.t ?? 0, end: all.points.at(-1)?.t ?? 0 }
  // The zoom remembers the series' first timestamp: another day starts whole, while a live reload of this one keeps it.
  const [zoomed, setZoom] = React.useState<{ anchor: number; window: TimeWindow } | null>(null)
  const [picking, setPicking] = React.useState<TimeWindow | null>(null)
  const within = zoomed?.anchor === bounds.start ? all.points.filter((p) => p.t >= zoomed.window.start && p.t <= zoomed.window.end) : []
  // A stretch with no readings in it shows the whole day instead.
  const zoom = zoomed && within.some((p) => p.bpm !== null) ? zoomed.window : null
  const hr = zoom ? { ...all, points: within } : all
  const { start: first, end: last } = zoom ?? bounds
  const domain = paddedDomain(hr.points.map((p) => p.bpm))
  const bpms = hr.points.map((p) => p.bpm).filter((b): b is number => b !== null)
  const zoneOf = (bpm: number) => hr.zones?.find((z) => bpm >= z.min && bpm <= z.max)?.label
  const summary = `Heart rate from ${at(first, tz)} to ${at(last, tz)}: low ${Math.min(...bpms)}, high ${Math.max(...bpms)} beats per minute.`
  // The day chart draws heart rate grey and colours it by zone only inside workouts (WHOOP's day view); an activity is all workout.
  const workouts = (hr.spans ?? []).filter((s) => s.kind === "workout")
  const inWorkout = (t: number) => variant === "activity" || workouts.some((s) => t >= s.start && t <= s.end)
  // A zone row pressed under the chart (ZoneFocus): its minutes in full over the rest, dimmed.
  const lit = useZoneFocus()
  const inLit = (bpm: number | null | undefined) => {
    if (lit === null || bpm == null) return false
    const from = hr.zones?.find((z) => z.zone === (lit || 1))?.min
    const next = hr.zones?.find((z) => z.zone === lit + 1)?.min ?? Infinity
    return from !== undefined && (lit === 0 ? bpm < from : bpm >= from && bpm < next)
  }
  const rows = hr.points.map((p, i) => {
    const on = inWorkout(p.t)
    // A minute at the edge of a workout belongs to both series, so the two strokes meet.
    const edge = i > 0 && inWorkout(hr.points[i - 1].t) !== on
    return { t: p.t, bpm: p.bpm, hot: on || edge ? p.bpm : null, cool: !on || edge ? p.bpm : null, lit: inLit(p.bpm) || inLit(hr.points[i - 1]?.bpm) ? p.bpm : null }
  })
  const hot = rows.flatMap((r) => (r.hot == null ? [] : [r.hot]))
  const hotTop = hot.length ? Math.max(...hot) : 0
  const hotBottom = hot.length ? Math.min(...hot) : 0
  const bands = zoneBands(hr.zones ?? [])
  // An activity marks its start and end with dashed lines and bold times under them (activity-weightlifting-detail-top, activity-running-detail-top).
  const workout = variant === "activity" ? workouts[0] : undefined
  const dim = lit === null ? 1 : 0.3
  const edges = workout && !zoom
  const right = workout ? 8 : 28
  const step = zoom ? zoomTickMinutes(last - first) : last - first <= 3_600_000 ? 15 : last - first <= 3 * 3_600_000 ? 30 : 60
  const range = (w: TimeWindow) => `${at(w.start, tz)} \u2013 ${at(w.end, tz)}`
  const onPointerDown = useDragSelect((drag, width, done) => {
    const w = drag && selectedWindow({ start: first, end: last }, { x0: Y_AXIS, x1: width - right }, drag, bounds, variant === "activity" ? 2 * 60_000 : undefined)
    setPicking(done ? null : w)
    if (done && w && all.points.some((p) => p.bpm !== null && p.t >= w.start && p.t <= w.end)) setZoom({ anchor: bounds.start, window: w })
  })

  return (
    <div className="relative touch-pan-y" onPointerDown={onPointerDown} onDoubleClick={() => setZoom(null)}>
      <ChartFigure summary={summary} config={{ bpm: { label: "Heart rate", color: "var(--strain)" } }} className={variant === "day" ? "h-[200px]" : "h-[180px]"}>
        <AreaChart data={rows} accessibilityLayer margin={{ top: workout ? 8 : 18, right, bottom: 0, left: 0 }}>
          <defs>
            <BandGradient id={`hr-line-${id}`} top={hotTop} bottom={hotBottom} bands={bands} />
            {/* The fill is one soft fade in the peak's colour: band stops in a fill read as stacked blocks. */}
            <FadeGradient id={`hr-fill-${id}`} color={bandColor(hotTop, bands)} from={0.3} />
            <FadeGradient id={`hr-cool-${id}`} color="var(--foreground)" from={0.1} />
          </defs>
          <CartesianGrid {...GRID} />
          {variant === "day" && spanAreas(hr.spans)}
          {variant === "day" && zoneStrips(hr.zones, domain)}
          {workout &&
            [workout.start, workout.end].map((x) => (
              <ReferenceLine
                key={x}
                x={x}
                stroke="var(--foreground-secondary)"
                strokeDasharray="3 3"
                ifOverflow="hidden"
                label={({ viewBox }: { viewBox?: { x?: number; y?: number; height?: number } }) => <circle cx={viewBox?.x ?? 0} cy={(viewBox?.y ?? 0) + (viewBox?.height ?? 0)} r={2.5} fill="var(--foreground)" />}
              />
            ))}
          <XAxis
            dataKey="t"
            type="number"
            scale="time"
            domain={[first, last]}
            allowDataOverflow
            ticks={edges ? [workout.start, workout.end] : variant === "day" && !zoom ? hourTicks(first, last, 6, tz) : clockTicks(first, last, step, tz)}
            tickFormatter={(v: number) => at(v, tz)}
            interval={edges ? 0 : "preserveStartEnd"}
            minTickGap={24}
            {...AXIS}
            {...(edges && { tick: { fill: "var(--foreground)", fontSize: 12, fontWeight: 700 } })}
          />
          <YAxis domain={domain} width={Y_AXIS} tickCount={4} {...AXIS} />
          {picking && <ReferenceArea x1={picking.start} x2={picking.end} fill="var(--foreground)" fillOpacity={0.1} ifOverflow="hidden" />}
          {hr.now && <ReferenceLine x={hr.now} stroke="var(--chart-cursor)" strokeDasharray="4 4" ifOverflow="hidden" />}
          <ChartTooltip
            isAnimationActive={false}
            cursor={LINE_CURSOR}
            content={
              <ChartTooltipContent
                className={TOOLTIP_CLASS}
                hideIndicator
                labelFormatter={(_, payload) => at(Number(payload?.[0]?.payload?.t), tz)}
                formatter={(v, name) => {
                  if (name !== "bpm") return null
                  const bpm = Number(v)
                  const z = zoneOf(bpm)
                  return (
                    <div className="grid gap-1">
                      <TooltipLine color={bandPaint("", bpm, bpm, bands)}>{bpm} bpm</TooltipLine>
                      {z && <span className="text-muted-foreground">{z}</span>}
                    </div>
                  )
                }}
              />
            }
          />
          {/* The full series, invisible: it carries the tooltip and the scrubbed dot across both strokes. */}
          <Area
            dataKey="bpm"
            type="monotone"
            stroke="none"
            fill="none"
            connectNulls={false}
            isAnimationActive={false}
            activeDot={(d: { cx?: number; cy?: number; payload?: { bpm: number | null } }) => <GlowDot cx={d.cx} cy={d.cy} fill={bandPaint("", d.payload?.bpm ?? 0, d.payload?.bpm ?? 0, bands)} />}
          />
          <Area dataKey="cool" type="monotone" stroke="var(--muted-foreground)" strokeWidth={1.25} fill={`url(#hr-cool-${id})`} connectNulls={false} activeDot={false} tooltipType="none" opacity={dim} {...anim} />
          <Area dataKey="hot" type="monotone" stroke={bandPaint(`hr-line-${id}`, hotTop, hotBottom, bands)} strokeWidth={1.75} fill={hotTop > domain[0] ? `url(#hr-fill-${id})` : "none"} connectNulls={false} activeDot={false} tooltipType="none" opacity={dim} {...anim} />
          {lit !== null && <Area dataKey="lit" type="monotone" stroke={lit ? DATA_COLORS[ZONE_COLOR[lit] ?? "strain"].css : "var(--foreground)"} strokeWidth={2.5} fill="none" connectNulls={false} activeDot={false} tooltipType="none" isAnimationActive={false} />}
        </AreaChart>
      </ChartFigure>
      {picking ? (
        <span aria-hidden className={`${ZOOM_PILL} left-1/2 -translate-x-1/2`}>
          {range(picking)}
        </span>
      ) : (
        zoom && (
          <button
            type="button"
            aria-label={`Reset zoom, ${range(zoom)}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              // The button goes with the zoom: a keyboard press hands its focus to the chart (a tab stop) beside it.
              if (e.detail === 0) e.currentTarget.parentElement?.querySelector<SVGElement>("svg.recharts-surface")?.focus()
              setZoom(null)
            }}
            className={`${ZOOM_PILL} left-9 outline-none after:absolute after:-inset-x-2 after:-inset-y-2.5 hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50`}
          >
            {range(zoom)} <span aria-hidden>×</span>
          </button>
        )
      )}
    </div>
  )
}

/** Heart rate across the day or an activity, with zones and markers (spec §5.7). */
export function IntradayHrChart({ data, variant = "day" }: IntradayHrChartProps) {
  const empty = (
    <div className="grid place-items-center">
      <EmptyState body="No heart-rate data for this day." />
    </div>
  )
  return (
    <MetricState
      metric={data}
      skeleton={<IntradayHrChartSkeleton variant={variant} />}
      empty={empty}
      renderReason={(r) => (
        <div className="grid place-items-center">
          <ReasonPlaceholder reason={r} size="md" />
        </div>
      )}
    >
      {(hr) => (hr.points.some((p) => p.bpm !== null) ? <Chart hr={hr} variant={variant} /> : empty)}
    </MetricState>
  )
}

export function IntradayHrChartSkeleton({ variant = "day" }: { variant?: "day" | "activity" }) {
  return <Skeleton aria-hidden className={`${variant === "day" ? "h-[200px]" : "h-[180px]"} rounded-lg bg-muted/60`} />
}
IntradayHrChart.Skeleton = IntradayHrChartSkeleton
