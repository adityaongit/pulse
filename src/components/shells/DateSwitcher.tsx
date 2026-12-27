"use client"

import * as React from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { ChevronLeft, ChevronRight, LoaderCircle } from "lucide-react"
import { cn } from "@/lib/utils"
import { calendarContext, type CalendarContext } from "@/lib/calendar"
import { pillLabel, rangeLabel } from "@/lib/format"
import { dayHref, parseDay, stepDay, weekOf } from "@/lib/url"
import { Dialog, DialogTrigger } from "@/components/ui/dialog"
import { CalendarPanel } from "./CalendarPanel"
import { useShellCalendar } from "./ShellStatus"
import { useDaySwipe } from "./useDaySwipe"

export type DateSwitcherProps = {
  mode: "day" | "week"
  /** The calendar's colouring; default from the route (/strain and /activity Strain, /sleep Sleep, else Recovery). */
  calendar?: CalendarContext
  /**
   * `header`: the date is the detail header's title between two small chevrons (Recovery, Strain,
   * Sleep, spec §4.4). `body` (default): the pill, in a header or under it.
   */
  placement?: "header" | "body"
  /** Home's top row: below 400 px the pill tightens (24 px chevrons, snug label) so the row fits at 320 px. */
  narrow?: boolean
  /**
   * false: the label alone, no chevrons (the score screens' "TODAY", spec §11 R33). The label still opens the calendar
   * and the arrow keys still step days.
   */
  steppers?: boolean
}

const PRESS = "transition-[background-color,color,scale] duration-150 ease-standard outline-none focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-[0.96]"
// 32 px visual, 44 px hit area (spec §4.3.1); the next chevron greys out on today.
const STEP = cn(
  // Hover brightens the chevron only: a filled circle beside the label pill reads as a second, clashing pill.
  "relative grid size-7 place-items-center rounded-full text-foreground/75 after:absolute after:-inset-2 hover:text-foreground disabled:pointer-events-none disabled:text-foreground/35",
  PRESS
)
const BARE_STEP = cn(
  // 36 px visual; the hit area grows to 44 tall (and 40 wide, stopping short of the label's).
  "relative grid size-9 place-items-center rounded-full text-foreground/70 after:absolute after:-inset-x-0.5 after:-inset-y-1 hover:text-foreground disabled:pointer-events-none disabled:text-foreground/25",
  PRESS
)
// 11 px caps: the reference app's "TODAY" is 39 pt wide with a 7.3 pt cap height [latest-home-top-2], [latest-home-sticky-header-user-2025] (spec §11 F4).
const LABEL = "text-[11px] leading-4 font-bold tracking-[0.1em] whitespace-nowrap uppercase tabular-nums"

/** Keys that belong to the focused control, not to day stepping. */
function ownsArrows(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false
  return (
    target.isContentEditable ||
    !!target.closest("input, textarea, select, [role=slider], [role=dialog], [data-slot=toggle-group], .recharts-wrapper")
  )
}

// Home below 400 px: 24 px chevrons (hit area still 40 px) and a label sized to its text.
const NARROW_STEP = "max-[400px]:size-6"
const NARROW_LABEL = "max-[400px]:min-w-0 max-[400px]:px-2.5"

function Switcher({ mode, calendar, placement = "body", narrow = false, steppers = true }: DateSwitcherProps) {
  const { today, firstDay } = useShellCalendar()
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const [open, setOpen] = React.useState(false)
  // The pill shows the app's one spinner while the next day loads (spec §2.7 "Loading a past day").
  const [loading, startLoading] = React.useTransition()
  const { d } = parseDay(params.get("d") ?? undefined, today)
  // While the next day loads, the page keeps the previous day dimmed to 60 % (spec §2.7): a flag on <main>
  // that the content column reads (`in-data-day-loading:`), so no page re-renders for it.
  React.useEffect(() => {
    const main = document.getElementById("main")
    if (!main || !loading) return
    main.dataset.dayLoading = ""
    return () => {
      delete main.dataset.dayLoading
    }
  }, [loading])

  const week = mode === "week"
  const [weekStart, weekEnd] = weekOf(d)
  const atEnd = week ? weekStart >= weekOf(today)[0] : d >= today
  const atStart = !!firstDay && (week ? weekStart <= firstDay : d <= firstDay)
  const unit = week ? "week" : "day"

  // The day the last step asked for. `d` only moves when a navigation commits, so a second tap while the
  // first day loads steps from here, not from `d`; once nothing is loading, the URL is the truth again.
  const target = React.useRef(d)
  React.useEffect(() => {
    if (!loading) target.current = d
  }, [d, loading])

  const go = React.useCallback(
    (day: string) => {
      const next = stepDay(day, 0, today, firstDay)
      target.current = next
      // replace, not push: the back gesture leaves the screen instead of stepping through days (spec §8).
      startLoading(() => router.replace(dayHref(`${pathname}?${params}`, next, today), { scroll: false }))
    },
    [router, pathname, params, today, firstDay]
  )
  const step = week ? 7 : 1
  const by = React.useCallback((n: number) => go(stepDay(target.current, n, today, firstDay)), [go, today, firstDay])

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || ownsArrows(e.target)) return
      if (e.key === "ArrowLeft" && !atStart) by(-step)
      else if (e.key === "ArrowRight" && !atEnd) by(step)
      else return
      e.preventDefault()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [step, atStart, atEnd, by])

  useDaySwipe(React.useCallback((dir) => (dir < 0 ? !atStart : !atEnd) && by(dir * step), [step, atStart, atEnd, by]))

  const label = week ? rangeLabel(weekStart, weekEnd) : pillLabel(d, today)
  const bare = placement === "header"
  const text = loading ? (
    <LoaderCircle aria-hidden className="mx-auto size-4 animate-spin motion-reduce:animate-none" strokeWidth={2} />
  ) : (
    // Keyed so a new day cross-fades in rather than snapping (150 ms, opacity only).
    <span key={label} className="block animate-in duration-150 fade-in-0">
      {label}
    </span>
  )

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <div className={cn("inline-flex items-center", bare ? "gap-1" : "h-[30px] rounded-full bg-foreground/[0.04] p-px")}>
        {steppers && (
          <button type="button" className={bare ? BARE_STEP : cn(STEP, narrow && NARROW_STEP)} aria-label={`Previous ${unit}`} disabled={atStart} onClick={() => by(-step)}>
            <ChevronLeft aria-hidden className={bare ? "size-4" : "size-[18px]"} strokeWidth={2.25} />
          </button>
        )}
        <DialogTrigger asChild>
          <button
            type="button"
            aria-label={`${label}. Open calendar`}
            aria-busy={loading || undefined}
            className={cn(
              PRESS,
              bare
                ? "relative h-9 min-w-28 rounded-full px-2 text-center after:absolute after:inset-x-0 after:-inset-y-1 text-xs leading-4 font-bold tracking-[0.1em] whitespace-nowrap uppercase tabular-nums hover:text-foreground-secondary"
                : cn(LABEL, "relative h-7 min-w-24 rounded-full bg-foreground/[0.08] px-4 text-center after:absolute after:inset-x-0 after:-inset-y-2 hover:bg-foreground/[0.12]", narrow && NARROW_LABEL)
            )}
          >
            {text}
          </button>
        </DialogTrigger>
        {steppers && (
          <button type="button" className={bare ? BARE_STEP : cn(STEP, narrow && NARROW_STEP)} aria-label={`Next ${unit}`} disabled={atEnd} onClick={() => by(step)}>
            <ChevronRight aria-hidden className={bare ? "size-4" : "size-[18px]"} strokeWidth={2.25} />
          </button>
        )}
      </div>
      <CalendarPanel
        selected={d}
        context={calendar ?? calendarContext(pathname)}
        onSelect={(day) => {
          go(day)
          setOpen(false)
        }}
      />
    </Dialog>
  )
}

/** the reference app's date pill (spec §4.3). Reads `?d=`; changes it with router.replace. */
export function DateSwitcher(props: DateSwitcherProps) {
  return (
    <React.Suspense fallback={<div aria-hidden className={cn(props.placement === "header" ? "h-9 w-44" : "h-[30px] w-40 rounded-full bg-foreground/[0.04]", props.narrow && "max-[400px]:w-32")} />}>
      <Switcher {...props} />
    </React.Suspense>
  )
}
