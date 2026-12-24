"use client"

import * as React from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { ChevronLeft, ChevronRight, Plus, X, ZoomIn, ZoomOut } from "lucide-react"
import { Bar, CartesianGrid, ComposedChart, Line, ReferenceArea, ReferenceDot, ReferenceLine, XAxis, YAxis } from "recharts"
import { cn } from "@/lib/utils"
import { DATA_COLORS, recoveryColor, STRESS_COLOR, stressLevel } from "@/lib/bands"
import { bandColor, STAGE_LANE } from "@/lib/charts"
import { clampStart, pickLevel, zoomViewport } from "@/lib/chartmath"
import { formatValue, MISSING, spoken, type FormatKey } from "@/lib/format"
import { withParam } from "@/lib/url"
import type { ChartDayVM, ChartDef, ChartGroups, ChartSeriesVM } from "@/server/queries/chart"
import { AXIS, BandGradient, bandPaint, ChartFigure, FadeGradient, GlowDot, GRID, LINE_CURSOR, Pill, TOOLTIP_CLASS, TooltipLine, wholeTick, type Band } from "@/components/charts/ChartFrame"
import { spanAreas, zoneBands, zoneStrips } from "@/components/charts/IntradayHrChart"
import { CapBar } from "@/components/charts/TrendChart"
import { LABEL, SEGMENT_ITEM, SEGMENT_TRACK, ValueUnit } from "@/components/metrics/primitives"
import { EmptyState } from "@/components/shells/EmptyState"
import { SectionShell } from "@/components/shells/SectionShell"
import { useOptionalShellCalendar } from "@/components/shells/ShellStatus"
import { ChartTooltip } from "@/components/ui/chart"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { MetricSheet } from "../trends/MetricSheet"
import {
  alignDaily,
  compareDomain,
  DAILY_RANGES,
  dailySeries,
  DAY_COMPARE,
  DAY_VIEW,
  dayReference,
  daySeries,
  dayWhy,
  deltaText,
  drawsBars,
  extentOf,
  gainNotes,
  inWorkouts,
  levelsFor,
  NO_COMPARE,
  noteFor,
  parseRange,
  plotRows,
  pointLabels,
  RANGE_TEXT,
  runningStats,
  STAGE_NAME,
  stageNotes,
  summaryOf,
  valueText,
  windowFor,
  windowText,
  workoutNotes,
  workoutWindow,
  yDomain,
  type PlotRow,
  type Series,
  type SeriesColor,
} from "./model"
import { usePanZoom, type Viewport } from "./usePanZoom"

export type ChartExplorerProps = {
  groups: ChartGroups
  def: ChartDef
  /** The metric beside it: picked, or a day view's own default. */
  cmp: ChartDef | null
  /** A metric's whole history, or one day of it. */
  series: ChartSeriesVM | null
  cmpSeries: ChartSeriesVM | null
  day: ChartDayVM | null
  cmpDay: ChartDayVM | null
  d: string
  today: string
}

const EMPTY_DAY = {
  hr: "No heart rate recorded on this day.",
  strain: "No Strain on this day: too little heart rate was recorded to score it.",
  stress: "No stress readings on this day.",
  energy: "No Energy Bank on this day.",
  sleep: "No night recorded for this day.",
}
const AVG_OF = { hr: "Avg HR", strain: "Avg strain", stress: "Avg stress", energy: "Avg energy", sleep: "Avg HR" }

const HUE: Record<SeriesColor, string> = {
  strain: DATA_COLORS.strain.css,
  sleep: DATA_COLORS.sleep.css,
  band: DATA_COLORS["recovery-green"].css,
  stress: DATA_COLORS["stress-high"].css,
  zones: DATA_COLORS["recovery-red"].css,
  single: DATA_COLORS["chart-5"].css,
}

/** Band and stress metrics are coloured by value and heart rate by zone; everything else is one colour (null). */
function bandsOf(colorBy: SeriesColor, zones: ChartDayVM["zones"]): Band[] | null {
  if (colorBy === "band") return [0, 34, 67].map((from) => ({ from, color: DATA_COLORS[recoveryColor(from)].css }))
  if (colorBy === "stress") return [0, 30, 60].map((from) => ({ from, color: DATA_COLORS[STRESS_COLOR[stressLevel(from)]].css }))
  if (colorBy === "zones" && zones.length) return zoneBands(zones)
  return null
}

/** Durations always read h:mm; other whole numbers drop their ".0". */
const tickText = (format: FormatKey) => (format === "duration" ? (v: number) => formatValue(format, v) : wholeTick((v) => formatValue(format, v)))
const axisWidth = (ticks: number[], text: (v: number) => string) => Math.max(28, 12 + 7 * Math.max(...ticks.map((t) => text(t).length)))

const ICON_BUTTON =
  "relative grid size-9 place-items-center rounded-full bg-secondary text-foreground outline-none transition-[background-color,scale] duration-150 ease-standard after:absolute after:-inset-1 hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-[0.96] disabled:pointer-events-none disabled:opacity-40"
const COMPARE = "relative inline-flex items-center gap-1.5 rounded-md outline-none after:absolute after:-inset-x-2 after:-inset-y-3 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"

/** What the chart draws, before any window on it: both series, their colours and what the readout says of each point. */
function modelOf({ def, cmp, series, cmpSeries, day, cmpDay, d, today }: Omit<ChartExplorerProps, "groups">, clock: "12" | "24" | undefined) {
  const mode = day ? "day" : "daily"
  const view = day?.view ?? null
  const named = view ? DAY_VIEW[view] : def
  const primary = day ? daySeries(day, named.label, named.unit, named.format) : dailySeries(def, series!)
  let compare: Series | null = null
  if (day) {
    // A compare with nothing on this day (no Energy Bank yet) draws no line and no axis.
    if (cmpDay?.ys.some((y) => y !== null)) compare = daySeries(cmpDay, DAY_VIEW[cmpDay.view].label, DAY_VIEW[cmpDay.view].unit, DAY_VIEW[cmpDay.view].format)
  } else if (cmp && cmpSeries) {
    const partial = alignDaily(series!, { ...cmpSeries, values: cmpSeries.partial.map(Number) })
    compare = { ...dailySeries(cmp, cmpSeries), xs: primary.xs, ys: alignDaily(series!, cmpSeries), partial: partial.map((p) => p === 1) }
  }
  const days = series?.days ?? null
  const extent = extentOf(mode, primary, day?.from, day?.to)
  const workouts = view === "hr" && def.key === "workouts"
  const bands = bandsOf(primary.colorBy, day?.zones ?? [])
  const color = view === "sleep" ? HUE.sleep : HUE[primary.colorBy]
  // Heart rate beside Day Strain keeps its zone colours (Strain builds only in the zones); elsewhere it is one quiet colour.
  const compareBands = compare && view === "strain" && cmpDay ? bandsOf(compare.colorBy, cmpDay.zones) : null
  const compareColor = compare && HUE[compare.colorBy] !== color ? HUE[compare.colorBy] : "var(--chart-4)"
  const baseline = series?.baseline ?? null
  const band = day?.band
  const shade = baseline
    ? { lo: baseline.mean - baseline.sd, hi: baseline.mean + baseline.sd, label: "Shaded: your normal range" }
    : band
      ? { ...band, label: `Shaded: Strain Target ${formatValue("int", band.lo)}–${formatValue("pct", band.hi)}` }
      : null
  // A heart-rate day draws its metric's own value as a named line: the day's resting heart rate, or its average.
  const ref = view === "hr" ? dayReference(def.key, day!.refs) : null
  const line = ref ? { y: ref.y, label: `${ref.label} ${valueText(ref.y, primary.format, primary.unit)}` } : (series?.reference ?? null)
  // What a day view says of each point from its own data; null leaves it to the window's normal range or average.
  const refNotes = ref && primary.ys.map((v) => noteFor(v, primary.format, primary.unit, { reference: ref }))
  const notes: (string | null)[] | null = !day
    ? primary.partial!.map((p) => (p ? "So far today" : null))
    : view === "sleep"
      ? stageNotes(primary.xs, day.stages, day.bed, day.wake, clock)
      : view === "strain"
        ? gainNotes(primary)
        : workouts
          ? workoutNotes(primary.xs, day.spans).map((w, i) => w ?? refNotes?.[i] ?? null)
          : refNotes
  const hot = workouts && day!.spans.some((s) => s.kind === "workout") ? inWorkouts(primary.xs, day!.spans) : null
  const at = days?.indexOf(d) ?? -1
  return {
    mode, view, primary, compare, days, extent, bands, color, compareBands, compareColor, baseline, shade, line, notes, workouts,
    rows: plotRows(mode, primary, compare).map((r) => ({ ...r, hot: hot && r.i >= 0 && hot[r.i] ? r.y : null })),
    hot: !!hot,
    faded: primary.ys.map((_, i) => !!(series?.partial[i] || series?.provisional[i])),
    dates: pointLabels(mode, primary.xs, days, today, clock),
    levels: levelsFor(mode, days, extent.min, extent.max, clock),
    end: at >= 0 ? at : primary.xs.length - 1,
    home: workouts ? workoutWindow(day!.spans, extent) : null,
    last: primary.cumulative ? primary.ys.findLastIndex((y) => y !== null) : -1,
    empty: primary.ys.every((y) => y === null),
  } as const
}
type Model = ReturnType<typeof modelOf>

/** The chart explorer: the pickers, the range, the window's numbers and the chart that pans and zooms. */
export function ChartExplorer({ groups, ...data }: ChartExplorerProps) {
  const { def, cmp, series, cmpSeries, day, cmpDay, d, today } = data
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const clock = useOptionalShellCalendar()?.timeFormat
  const [, startLoading] = React.useTransition()
  // While a day view loads or leaves, the URL is ahead of the data: the range follows what is on screen.
  const asked = parseRange(params.get("r"), !!def.day)
  const range = day ? "day" : asked === "day" ? "m" : asked
  const m = React.useMemo(() => modelOf({ def, cmp, series, cmpSeries, day, cmpDay, d, today }, clock), [def, cmp, series, cmpSeries, day, cmpDay, d, today, clock])

  const home = React.useMemo(() => {
    if (m.home) return m.home
    return m.mode === "day" ? { start: m.extent.min, span: m.extent.max - m.extent.min } : windowFor(range, m.primary, m.end)
  }, [m, range])
  // A window someone moved to lasts as long as what it is a window on.
  const key = `${def.key}|${range}|${d}`
  const [moved, setMoved] = React.useState<{ key: string; view: Viewport } | null>(null)
  const view = moved?.key === key ? moved.view : home
  const setView = (v: Viewport | null) => setMoved(v && { key, view: v })

  const href = (changes: Record<string, string | null>) =>
    Object.entries(changes).reduce((search, [k, v]) => withParam(search, k, v), params.toString()) || "?"
  const go = (changes: Record<string, string | null>) => startLoading(() => router.replace(`${pathname}${href(changes)}`, { scroll: false }))
  const pickRange = (r: string) => {
    if (!r) return
    setMoved(null)
    // Every daily range is a window on the same data, so only going to or from a day asks the server.
    if (r === "day" || day) go({ r })
    else window.history.replaceState(null, "", `${pathname}${withParam(params.toString(), "r", r)}`)
  }

  const compareParam = params.get("compare")
  const metricGroups = groups.map((g) => ({
    group: g.group,
    metrics: g.metrics.map((x) => ({
      key: x.key,
      label: x.label,
      // A metric without a day of its own falls back to its month; a compare that was for the old metric is dropped.
      href: href({ metric: x.key, ...(day && !x.day && { r: "m" }), ...((compareParam === x.key || compareParam === NO_COMPARE) && { compare: null }) }),
    })),
  }))
  const compareGroups = day
    ? [{ group: "Same day", metrics: DAY_COMPARE.filter((x) => x.view !== day.view).map((x) => ({ key: x.key, label: DAY_VIEW[x.view].label, href: href({ compare: x.key }) })) }]
    : groups.map((g) => ({ group: g.group, metrics: g.metrics.filter((x) => x.key !== def.key).map((x) => ({ key: x.key, label: x.label, href: href({ compare: x.key }) })) }))

  const { primary, compare } = m
  const from = view.start
  const to = view.start + view.span
  const stats = summaryOf(primary, from, to)
  const running = primary.cumulative ? runningStats(primary, from, to) : null
  const compareAvg = compare && summaryOf(compare, from, to).avg
  const compareName = day && cmpDay ? DAY_VIEW[cmpDay.view].label : cmp?.label
  const when = windowText(m.mode, from, to, m.days, today, clock)
  const text = (v: number | null) => formatValue(primary.format, v)
  const numbers: [string, string, string | undefined][] = running
    ? [
        ["Strain", text(running.end), primary.unit],
        ["Gained", running.gained === null ? MISSING : deltaText(running.gained, primary.format), primary.unit],
        compare && cmpDay ? [AVG_OF[cmpDay.view], formatValue(compare.format, compareAvg), compare.unit] : ["At start", text(running.start), primary.unit],
      ]
    : [
        ["Average", text(stats.avg), primary.unit],
        ["Low", text(stats.min), primary.unit],
        ["High", text(stats.max), primary.unit],
      ]
  const summary = `${primary.label}${compare ? ` with ${compare.label}` : ""}, ${when}: ${numbers.map(([label, v, unit]) => `${label.toLowerCase()} ${v === MISSING ? "no data" : spoken(v, unit)}`).join(", ")}.`

  const { min, max, minSpan } = m.extent
  const shift = (by: number) => setView({ start: clampStart(from + by * view.span, view.span, min, max), span: view.span })
  const zoom = (scale: number) => setView(zoomViewport(from, view.span, from + view.span / 2, scale, min, max, minSpan))
  const controls = [
    { label: "Earlier", Icon: ChevronLeft, off: from <= min, onClick: () => shift(-1) },
    { label: "Later", Icon: ChevronRight, off: to >= max, onClick: () => shift(1) },
    { label: "Zoom out", Icon: ZoomOut, off: view.span >= max - min, onClick: () => zoom(0.5) },
    { label: "Zoom in", Icon: ZoomIn, off: view.span <= minSpan, onClick: () => zoom(2) },
  ]

  return (
    <div className="flex flex-col gap-4 xl:gap-6">
      <MetricSheet groups={metricGroups} current={def.key} />
      <SectionShell variant="card" level={2} title={def.label} info={false}>
        {day && <p className="-mt-2 mb-4 text-[13px] leading-[18px] text-pretty text-muted-foreground">{dayWhy(day.view, def.key, compare && cmpDay ? cmpDay.view : null)}</p>}
        <ToggleGroup type="single" value={range} onValueChange={pickRange} spacing={0} className={cn(SEGMENT_TRACK, "mb-4 w-full md:w-fit")} aria-label="Range">
          {(def.day ? (["day", ...DAILY_RANGES] as const) : DAILY_RANGES).map((r) => (
            <ToggleGroupItem key={r} value={r} aria-label={RANGE_TEXT[r][1]} className={cn(SEGMENT_ITEM, "flex-1 rounded-md! px-2 hover:bg-transparent md:min-w-14")}>
              {RANGE_TEXT[r][0]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>

        <div aria-live="polite" className="mb-3">
          <p className="mb-2 text-[13px] leading-[18px] font-medium text-foreground-secondary tabular-nums">{when}</p>
          <dl className="flex gap-3">
            {numbers.map(([label, value, unit]) => (
              <div key={label} className="min-w-0 flex-1 md:flex-none md:pr-8">
                <dt className={cn(LABEL, "text-muted-foreground")}>{label}</dt>
                <dd>
                  <ValueUnit value={value} unit={value === MISSING ? undefined : unit} className="block font-numeric text-2xl leading-8 font-bold whitespace-nowrap md:text-[28px]" />
                </dd>
              </div>
            ))}
          </dl>
        </div>

        {m.empty ? (
          <div className="grid h-[300px] place-items-center">
            <EmptyState body={day ? EMPTY_DAY[day.view] : `No ${def.label.toLowerCase()} recorded yet.`} />
          </div>
        ) : (
          <Plot m={m} day={day} view={view} setView={setView} summary={summary} />
        )}

        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <div className={cn(LABEL, "flex min-w-0 flex-wrap items-center gap-x-4 gap-y-3 text-[11px] text-foreground-secondary")}>
            <Key color={m.bands?.at(-1)?.color ?? m.color}>{primary.label}</Key>
            {m.line && <Key color="var(--chart-cursor)" mark="dash">{m.line.label}</Key>}
            {m.workouts && <Key color="var(--strain)" mark="block">Workouts</Key>}
            {(["awake", "rem", "light", "deep"] as const).map((s) => day?.stages.some((x) => x.stage === s) && <Key key={s} color={DATA_COLORS[`stage-${s}`].css} mark="block">{STAGE_NAME[s]}</Key>)}
            {cmp ? (
              <button type="button" aria-label={`Stop comparing with ${compareName}`} onClick={() => go({ compare: day ? NO_COMPARE : null })} className={cn(LABEL, COMPARE, "text-[11px]")}>
                <Key color={m.compareBands?.at(-1)?.color ?? m.compareColor}>
                  {compareName}
                  <span className="text-muted-foreground">{compareAvg != null ? ` · avg ${valueText(compareAvg, compare!.format, compare!.unit)}` : !compare ? " · none this day" : ""}</span>
                </Key>
                <X aria-hidden className="size-3.5 shrink-0" strokeWidth={2} />
              </button>
            ) : (
              day?.view !== "sleep" && (
                <MetricSheet
                  groups={compareGroups}
                  title="Compare with"
                  trigger={{ label: "Compare with another metric", className: cn(LABEL, COMPARE), children: <>Compare <Plus aria-hidden className="size-4" strokeWidth={2.25} /></> }}
                />
              )
            )}
          </div>
          {!m.empty && (
            <div role="group" aria-label="Chart window" className="ml-auto flex items-center gap-2">
              {moved?.key === key && (
                <button type="button" onClick={() => setView(null)} className={cn(LABEL, COMPARE, "mr-2 text-[11px] text-foreground-secondary")}>
                  Reset
                </button>
              )}
              {controls.map(({ label, Icon, off, onClick }) => (
                <button key={label} type="button" aria-label={label} disabled={off} onClick={onClick} className={ICON_BUTTON}>
                  <Icon aria-hidden className="size-[18px]" strokeWidth={2} />
                </button>
              ))}
            </div>
          )}
        </div>
        {m.shade && <p className="mt-3 text-[13px] leading-5 text-muted-foreground">{m.shade.label}</p>}
      </SectionShell>
    </div>
  )
}

/** A legend entry: the series' swatch (a line, a dashed line or a block) and its name. */
function Key({ color, mark = "line", children }: { color: string; mark?: "line" | "dash" | "block"; children: React.ReactNode }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-left">
      <span
        aria-hidden
        className={cn("shrink-0", mark === "block" ? "size-2.5 rounded-[2px]" : mark === "line" ? "h-[3px] w-3 rounded-full" : "w-[18px] border-t-2 border-dashed")}
        style={mark === "dash" ? { borderColor: color } : { background: color }}
      />
      <span>{children}</span>
    </span>
  )
}

/** The night's four stage lanes take this share of the plot, under the heart rate. */
const LANES = 0.28

function Plot({ m, day, view, setView, summary }: { m: Model; day: ChartDayVM | null; view: Viewport; setView: (v: Viewport | null) => void; summary: string }) {
  const { primary, compare } = m
  const id = React.useId().replace(/:/g, "")
  const box = React.useRef<HTMLDivElement>(null)
  const [width, setWidth] = React.useState(360)
  React.useEffect(() => {
    const el = box.current
    if (!el) return
    const watch = new ResizeObserver(() => setWidth(el.getBoundingClientRect().width))
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  // The window under a gesture; the axes and the numbers wait for where it stops.
  const [live, setLive] = React.useState<Viewport | null>(null)
  const { start, span } = live ?? view

  const bars = drawsBars(primary, view.span)
  const domain = yDomain(primary, view.start, view.start + view.span, { bars, extra: [m.line?.y, m.shade?.lo, m.shade?.hi], count: 4 })
  const domain2 = compare && compareDomain(compare, view.start, view.start + view.span, domain.ticks.length)
  const lanes = !!day?.stages.length
  const floor = lanes ? domain.lo - ((domain.hi - domain.lo) * LANES) / (1 - LANES) : domain.lo
  const tick = tickText(primary.format)
  const tick2 = tickText(compare?.format ?? "int")
  const left = axisWidth(domain.ticks, tick)
  const zones = m.view === "hr" && !compare
  const right = domain2 ? axisWidth(domain2.ticks, tick2) : zones ? 28 : 12
  usePanZoom(box, {
    view: { start, span },
    extent: m.extent,
    left,
    right,
    onMove: setLive,
    onEnd: (v) => {
      setLive(null)
      if (v) setView(v)
    },
  })

  // One point past each side, so a line runs on to the plot's edge.
  const first = Math.max(0, m.rows.findIndex((r) => r.x >= start) - 1)
  const after = m.rows.findIndex((r) => r.x > start + span)
  const colorOf = (v: number) => (m.bands ? bandColor(v, m.bands) : m.color)
  const rows = m.rows.slice(first, after < 0 ? undefined : after + 1).map((r) => ({
    ...r,
    fill: r.y === null ? undefined : colorOf(r.y),
    fillOpacity: m.faded[r.i] ? 0.45 : 1,
  }))
  const edges = (pick: (r: (typeof rows)[number]) => number | null) => {
    const v = rows.map(pick).filter((x) => x !== null)
    return v.length ? ([Math.max(...v), Math.min(...v)] as const) : ([0, 0] as const)
  }
  const [top, bottom] = edges((r) => r.y)
  const [hotTop, hotBottom] = edges((r) => r.hot)
  const [cTop, cBottom] = edges((r) => r.c)
  const barColors = [...new Set(rows.flatMap((r) => (r.fill ? [r.fill] : [])))]
  const gradientOf = (c: string) => `bar-${id}-${barColors.indexOf(c)}`
  const plotWidth = Math.max(1, width - left - right)
  const level = m.levels[pickLevel(m.levels, span, plotWidth, m.mode === "day" ? 62 : 44)]
  const ticks = level.ticks.filter((t) => t.x >= start && t.x <= start + span)
  // A sparse series, or a line that only a few points make, shows its points.
  const dots = !bars && m.mode === "daily" && (primary.sparse || span <= 62)
  const stroke = m.bands ? bandPaint(`line-${id}`, top, bottom, m.bands) : m.color
  const latest = m.last >= 0 ? { x: primary.xs[m.last], y: primary.ys[m.last]! } : null

  return (
    <div ref={box} className="cursor-grab touch-pan-y active:cursor-grabbing" onDoubleClick={() => setView(null)}>
      <ChartFigure summary={summary} config={{ y: { label: primary.label } }} className="h-[300px] md:h-[380px]">
        <ComposedChart data={rows} accessibilityLayer margin={{ top: day?.spans.length || day?.bed != null ? 20 : 10, right: domain2 ? 0 : right, bottom: 0, left: 0 }}>
          <defs>
            {barColors.map((c) => (
              <FadeGradient key={c} id={gradientOf(c)} color={c} from={1} to={0.5} />
            ))}
            {m.bands && <BandGradient id={`line-${id}`} top={top} bottom={bottom} bands={m.bands} />}
            {m.bands && <BandGradient id={`hot-${id}`} top={hotTop} bottom={hotBottom} bands={m.bands} />}
            {m.compareBands && <BandGradient id={`cmp-${id}`} top={cTop} bottom={cBottom} bands={m.compareBands} />}
          </defs>
          <CartesianGrid yAxisId="y" {...GRID} />
          <XAxis
            dataKey="x"
            type="number"
            domain={[start, start + span]}
            allowDataOverflow
            ticks={ticks.map((t) => t.x)}
            tickFormatter={(x: number) => ticks.find((t) => t.x === x)?.text ?? ""}
            interval="preserveStart"
            minTickGap={8}
            {...AXIS}
          />
          <YAxis yAxisId="y" domain={[floor, domain.hi]} allowDataOverflow ticks={domain.ticks} tickFormatter={tick} width={left} interval={0} {...AXIS} />
          {domain2 && <YAxis yAxisId="c" orientation="right" domain={[domain2.lo, domain2.hi]} allowDataOverflow ticks={domain2.ticks} tickFormatter={tick2} width={right} interval={0} {...AXIS} />}
          {lanes && <YAxis yAxisId="stage" orientation="right" hide allowDataOverflow domain={[0, 4 / LANES]} />}
          {m.shade && <ReferenceArea yAxisId="y" y1={Math.max(m.shade.lo, domain.lo)} y2={Math.min(m.shade.hi, domain.hi)} fill="var(--chart-band)" fillOpacity={1} />}
          {spanAreas(day?.spans.map((s) => ({ kind: s.kind, label: s.label, start: s.from, end: s.to })), false, "y")}
          {zones && zoneStrips(day?.zones, [domain.lo, domain.hi], "y")}
          {day?.stages.map((s) => (
            <ReferenceArea key={s.from} yAxisId="stage" x1={s.from} x2={s.to} y1={STAGE_LANE[s.stage] + 0.2} y2={STAGE_LANE[s.stage] + 0.8} fill={DATA_COLORS[`stage-${s.stage}`].css} fillOpacity={1} ifOverflow="hidden" />
          ))}
          {([["Bed", day?.bed], ["Wake", day?.wake]] as const).map(
            ([label, x]) => x != null && <ReferenceLine key={label} yAxisId="y" x={x} stroke="var(--chart-cursor)" strokeDasharray="4 4" ifOverflow="hidden" label={{ value: label, position: "top", fontSize: 11, fill: "var(--foreground-secondary)" }} />
          )}
          {day?.now != null && <ReferenceLine yAxisId="y" x={day.now} stroke="var(--chart-cursor)" strokeDasharray="4 4" ifOverflow="hidden" />}
          {m.line && <ReferenceLine yAxisId="y" y={m.line.y} stroke="var(--chart-cursor)" strokeDasharray="4 4" ifOverflow="hidden" />}
          {/* Off while the chart moves under the pointer. */}
          <ChartTooltip isAnimationActive={false} cursor={live ? false : LINE_CURSOR} content={({ active, payload }) => (active && !live && payload?.length ? <Readout m={m} row={payload[0].payload as PlotRow} stats={summaryOf(primary, view.start, view.start + view.span)} /> : null)} />
          {bars && <Bar yAxisId="y" dataKey="y" barSize={Math.max(1, Math.min(28, (plotWidth / span) * 0.7))} shape={(b: object) => <CapBar {...b} gradientOf={gradientOf} />} isAnimationActive={false} />}
          {compare && (
            <Line yAxisId="c" dataKey="c" type="linear" stroke={m.compareBands ? bandPaint(`cmp-${id}`, cTop, cBottom, m.compareBands) : m.compareColor} strokeWidth={1.5} strokeOpacity={m.compareBands ? 0.7 : 1} connectNulls={compare.sparse} dot={compare.sparse && m.mode === "daily" ? { r: 2, fill: m.compareColor, strokeWidth: 0 } : false} activeDot={({ cx, cy, payload }: { cx?: number; cy?: number; payload?: PlotRow }) => (live ? <g /> : <GlowDot cx={cx} cy={cy} fill={m.compareBands && payload?.c != null ? bandColor(payload.c, m.compareBands) : m.compareColor} />)} isAnimationActive={false} />
          )}
          <Line
            yAxisId="y"
            dataKey="y"
            type="linear"
            stroke={bars ? "none" : m.hot ? "var(--muted-foreground)" : stroke}
            strokeWidth={m.hot ? 1.25 : 2}
            connectNulls={primary.sparse}
            dot={dots ? ({ cx, cy, index, payload }: { cx?: number; cy?: number; index?: number; payload?: (typeof rows)[number] }) => (payload?.y == null || cx == null || cy == null ? <g key={index} /> : <circle key={index} cx={cx} cy={cy} r={2.5} fill={payload.fill} fillOpacity={payload.fillOpacity} />) : false}
            activeDot={({ cx, cy, payload }: { cx?: number; cy?: number; payload?: (typeof rows)[number] }) => (bars || live ? <g /> : <GlowDot cx={cx} cy={cy} fill={payload?.fill} />)}
            isAnimationActive={false}
          />
          {m.hot && <Line yAxisId="y" dataKey="hot" type="linear" stroke={m.bands ? bandPaint(`hot-${id}`, hotTop, hotBottom, m.bands) : m.color} strokeWidth={2} dot={false} activeDot={false} isAnimationActive={false} />}
          {latest && latest.x >= start && latest.x <= start + span && (
            <ReferenceDot yAxisId="y" x={latest.x} y={latest.y} r={4} fill={m.color} stroke="var(--card)" strokeWidth={2} ifOverflow="visible" label={({ viewBox }: { viewBox?: { x?: number; y?: number } }) => <Pill x={(viewBox?.x ?? 0) + (latest.x < start + span / 2 ? 20 : -20)} y={(viewBox?.y ?? 0) + (latest.y > (domain.lo + domain.hi) / 2 ? 22 : -18)} text={valueText(latest.y, primary.format, primary.unit)} anchor="middle" />} />
          )}
        </ComposedChart>
      </ChartFigure>
    </div>
  )
}

/** The point under the pointer: when, each value, and how it reads. */
function Readout({ m, row, stats }: { m: Model; row: PlotRow; stats: { avg: number | null } }) {
  const { primary, compare } = m
  const v = row.i < 0 ? null : primary.ys[row.i]
  const c = compare && row.j >= 0 ? compare.ys[row.j] : null
  const note = m.notes?.[row.i] ?? noteFor(v, primary.format, primary.unit, { baseline: m.baseline, average: stats.avg })
  // A day names both series; a daily chart leaves the metric to the page and names only the compare.
  const name = (s: Series) => (m.mode === "day" ? `${s.label} ` : "")
  return (
    <div className={cn(TOOLTIP_CLASS, "grid min-w-32 gap-1.5 px-2.5 py-1.5 text-xs")}>
      <span className="font-medium">{m.dates[row.i] ?? ""}</span>
      <TooltipLine color={v === null ? undefined : m.bands ? bandColor(v, m.bands) : m.color}>{v === null ? "No data" : `${name(primary)}${valueText(v, primary.format, primary.unit)}`}</TooltipLine>
      {compare && (
        <TooltipLine color={c !== null && m.compareBands ? bandColor(c, m.compareBands) : m.compareColor}>
          {compare.label} {valueText(c, compare.format, compare.unit)}
        </TooltipLine>
      )}
      {note && <span className="text-muted-foreground">{note}</span>}
    </div>
  )
}
