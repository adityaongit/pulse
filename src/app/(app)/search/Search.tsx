"use client"

import * as React from "react"
import { useRouter, useSearchParams } from "next/navigation"
import {
  BatteryCharging,
  Bell,
  BookOpen,
  BotMessageSquare,
  CalendarCheck,
  CalendarRange,
  ChartLine,
  CircleGauge,
  Database,
  Dumbbell,
  Footprints,
  Heart,
  HeartPulse,
  Lightbulb,
  ListChecks,
  Moon,
  NotebookPen,
  Palette,
  PersonStanding,
  Plug,
  Search as SearchIcon,
  SlidersHorizontal,
  Sprout,
  Stethoscope,
  Target,
  Timer,
  UserRound,
  Utensils,
  Wind,
  Wrench,
  type LucideIcon,
} from "lucide-react"
import { searchEntries } from "@/lib/search"
import { dayHref, parseDay } from "@/lib/url"
import { LinkList, MORE_COLUMN } from "@/components/shells/LinkList"
import { useShellCalendar } from "@/components/shells/ShellStatus"
import { Input } from "@/components/ui/input"
import { STAT_ICON } from "../_lib/view"
import type { CatalogueEntry, SearchGroup } from "./catalogue"

const GROUP: Record<SearchGroup, { label: string; icon: LucideIcon }> = {
  scores: { label: "Scores", icon: CircleGauge },
  sleep: { label: "Sleep", icon: Moon },
  vitals: { label: "Vitals", icon: HeartPulse },
  activity: { label: "Activity", icon: Footprints },
  body: { label: "Body", icon: PersonStanding },
  nutrition: { label: "Nutrition", icon: Utensils },
  tools: { label: "Tools", icon: Wrench },
  settings: { label: "Settings", icon: SlidersHorizontal },
  help: { label: "Help", icon: BookOpen },
}
/** Screens and settings with their own icon (More's, where it lists them); metrics take Home's. */
const ICON: Record<string, LucideIcon> = {
  healthspan: Sprout,
  monitor: Stethoscope,
  heartRate: Heart,
  activities: Dumbbell,
  journal: NotebookPen,
  insights: Lightbulb,
  trends: ChartLine,
  reports: CalendarRange,
  coach: BotMessageSquare,
  account: UserRound,
  source: Plug,
  app: Palette,
  notifications: Bell,
  goals: Target,
  dailyGoals: Target,
  weeklyPlan: CalendarCheck,
  energy: BatteryCharging,
  chart: ChartLine,
  agents: Plug,
  breathe: Wind,
  record: Timer,
  behaviours: ListChecks,
  data: Database,
}
const iconOf = (e: CatalogueEntry) => ICON[e.id] ?? ((STAT_ICON[e.id] as React.ReactElement | undefined)?.type as LucideIcon | undefined) ?? GROUP[e.group].icon

// The last places opened, newest first, kept in this browser: ids only, never what was typed.
const RECENT_KEY = "pulse.search.recent"
const RECENT_MAX = 6
function readRecent(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]")
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, RECENT_MAX) : []
  } catch {
    return []
  }
}
function addRecent(id: string) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...readRecent().filter((x) => x !== id)].slice(0, RECENT_MAX)))
  } catch {
    // Storage is off (private window): no Recent list.
  }
}

/** The field and its results: Recent and Suggested before typing, then the matches grouped by kind, the best group first. Enter opens the top match. */
export function Search({ entries, suggested }: { entries: CatalogueEntry[]; suggested: string[] }) {
  const router = useRouter()
  const { today } = useShellCalendar()
  const { d } = parseDay(useSearchParams().get("d") ?? undefined, today)
  const [query, setQuery] = React.useState("")
  const [recent, setRecent] = React.useState<string[]>([])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- browser storage, only readable after hydration
  React.useEffect(() => setRecent(readRecent()), [])

  const results = searchEntries(entries, query)
  const hrefOf = (e: CatalogueEntry) => (e.day ? dayHref(e.href, d, today) : e.href)
  const pick = (ids: string[]) => ids.flatMap((id) => entries.find((e) => e.id === id) ?? [])
  const typed = query.trim() !== ""
  const lists: { title: string; list: CatalogueEntry[] }[] = typed
    ? [...new Set(results.map((e) => e.group))].map((g) => ({ title: GROUP[g].label, list: results.filter((e) => e.group === g) }))
    : [
        { title: "Recent", list: pick(recent) },
        { title: "Suggested", list: pick(suggested) },
      ]

  return (
    <div className={MORE_COLUMN}>
      <form
        role="search"
        className="relative"
        onSubmit={(e) => {
          e.preventDefault()
          if (!results[0]) return
          addRecent(results[0].id)
          router.push(hrefOf(results[0]))
        }}
      >
        <SearchIcon aria-hidden strokeWidth={1.75} className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Metrics, pages, settings"
          aria-label="Search Pulse"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          className="h-12 rounded-xl bg-foreground/[0.06] pl-11 text-base"
        />
      </form>
      <p role="status" className="sr-only">
        {typed && `${results.length} ${results.length === 1 ? "result" : "results"}`}
      </p>
      {typed && !results.length && <p className="mt-10 text-center text-[15px] leading-[22px] break-words text-muted-foreground">Nothing matches “{query.trim()}”</p>}
      {lists.map(({ title, list }) => list.length > 0 && <LinkList key={title} title={title} rows={list.map((e) => ({ label: e.label, href: hrefOf(e), icon: iconOf(e), onClick: () => addRecent(e.id) }))} />)}
    </div>
  )
}
