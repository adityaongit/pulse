"use client"

import * as React from "react"
import { ChartNoAxesColumn, Pencil, Plus, Search } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { DASHBOARD_GROUPS, DASHBOARD_LABEL, DASHBOARD_METRICS, type DashboardKey } from "@/lib/dashboard"
import { saveDashboard } from "@/server/actions/dashboard"
import { ResponsiveSheet, SHEET_SECTION } from "@/components/shells/ResponsiveSheet"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { ADD_CARD, ICON, NAME, SortableList, useFocusNext } from "./SortableList"
import { STAT_ICON } from "./view"

export type EditDashboardProps = {
  /** The metrics on Home now, in order. */
  keys: DashboardKey[]
  /** Metrics with no value in the last 30 days: still addable, marked "No data yet". */
  empty?: DashboardKey[]
}

const GROUP_LABEL = Object.fromEntries(DASHBOARD_GROUPS.map((g) => [g.key, g.label])) as Record<string, string>

/**
 * Home › My Dashboard's CUSTOMIZE (dashboard-customize-*, spec §11 CD1, CD2, R41): the reference app's full-screen editor.
 * "My Dashboard" holds the shown metrics in order, each dragged by its handle (or moved with the arrow keys on it) and
 * removed with its minus; "Add to My Dashboard" holds the rest by group with a search field, and a tap adds one at the
 * end. SAVE stores the list and shows Success.
 */
export function EditDashboard({ keys, empty = [] }: EditDashboardProps) {
  const [open, setOpen] = React.useState(false)
  const [shown, setShown] = React.useState(keys)
  const [query, setQuery] = React.useState("")
  const [saving, setSaving] = React.useState(false)
  const [done, setDone] = React.useState(false)
  const [status, setStatus] = React.useState("")
  const search = React.useRef<HTMLInputElement>(null)
  const focusNextRef = useFocusNext(search)

  const q = query.trim().toLowerCase()
  const hidden = DASHBOARD_METRICS.filter((m) => !shown.includes(m.key))
  const matches = hidden.filter((m) => !q || m.label.toLowerCase().includes(q) || GROUP_LABEL[m.group].toLowerCase().includes(q))
  const groups = DASHBOARD_GROUPS.map((g) => ({ ...g, items: matches.filter((m) => m.group === g.key) })).filter((g) => g.items.length)
  const noData = new Set(empty)

  const start = () => {
    setShown(keys)
    setQuery("")
    setStatus("")
    setDone(false)
    setOpen(true)
  }
  const remove = (i: number) => {
    const next = shown.filter((_, j) => j !== i)
    setShown(next)
    setStatus(`${DASHBOARD_LABEL[shown[i]]} removed from Home`)
    const after = next[Math.min(i, next.length - 1)]
    focusNextRef.current = after ? `dashboard-remove-${after}` : "dashboard-search"
  }
  const add = (key: DashboardKey) => {
    const i = matches.findIndex((m) => m.key === key)
    setShown([...shown, key])
    setStatus(`${DASHBOARD_LABEL[key]} added at position ${shown.length + 1}`)
    const after = matches[i + 1] ?? matches[i - 1]
    focusNextRef.current = after ? `dashboard-add-${after.key}` : "dashboard-search"
  }
  const save = async () => {
    setSaving(true)
    const r = await saveDashboard({ keys: shown }).catch(() => ({ ok: false as const, error: "network" }))
    setSaving(false)
    if (!r.ok) return void toast.error("Couldn’t save your dashboard. Try again.")
    setDone(true)
  }

  return (
    <>
      {/* the reference app's "CUSTOMIZE" with a pencil at the section header's right (home-my-plan-card-scroll-up). */}
      <Button
        variant="ghost"
        aria-label="Customize My Dashboard"
        onClick={start}
        className="relative -mr-2 h-8 gap-1.5 rounded-full px-2 text-xs leading-4 font-bold tracking-[0.1em] text-foreground uppercase after:absolute after:-inset-y-1.5 hover:bg-foreground/[0.06]"
      >
        Customize
        <Pencil aria-hidden strokeWidth={1.75} className="size-4" />
      </Button>
      <ResponsiveSheet
        open={open}
        onOpenChange={setOpen}
        title="Customize dashboard"
        size="screen"
        done={done ? { title: "Success", body: "Your preferences have been saved.", onDone: () => setOpen(false) } : null}
        footer={
          <Button size="sheet" variant="outline-pill" onClick={save} disabled={saving || shown.length === 0} aria-describedby={shown.length === 0 ? "dashboard-none" : undefined}>
            {saving ? "Saving…" : "Save"}
          </Button>
        }
      >
        <h3 id="dashboard-shown" className="mt-4 text-[22px] leading-7 font-semibold">
          My Dashboard
        </h3>
        {shown.length === 0 ? (
          <p id="dashboard-none" role="alert" className="py-4 text-[15px] leading-[22px] text-pretty text-foreground-secondary">
            Add at least one metric to save.
          </p>
        ) : (
          <SortableList
            id="dashboard"
            labelledBy="dashboard-shown"
            noun="metric"
            items={shown}
            setItems={setShown}
            labelOf={(k) => DASHBOARD_LABEL[k]}
            iconOf={(k) => STAT_ICON[k]}
            // dashboard-customize-reorder: the chart tile carries a small bar-chart glyph.
            noteOf={(k) => k === "stress" && <ChartNoAxesColumn aria-hidden strokeWidth={1.5} className="size-5 shrink-0 text-muted-foreground" />}
            onRemove={remove}
            say={setStatus}
            focusNextRef={focusNextRef}
          />
        )}

        <h3 id="dashboard-add" className={cn(SHEET_SECTION, "mt-8")}>
          Add to My Dashboard
        </h3>
        <div className="relative mt-3">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2 text-muted-foreground" strokeWidth={1.75} />
          <Input
            ref={search}
            id="dashboard-search"
            name="metric-search"
            spellCheck={false}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search metrics…"
            aria-label="Search metrics"
            autoComplete="off"
            enterKeyHint="search"
            className="h-12 rounded-xl bg-foreground/[0.06] pl-10 text-base"
          />
        </div>
        {groups.map((g) => (
          <section key={g.key} aria-labelledby={`dashboard-group-${g.key}`} className="mt-5">
            <h4 id={`dashboard-group-${g.key}`} className="text-[13px] leading-4 font-semibold text-foreground-secondary">
              {g.label}
            </h4>
            <ul className="mt-2 space-y-3">
              {g.items.map((m) => (
                <li key={m.key}>
                  <button
                    id={`dashboard-add-${m.key}`}
                    type="button"
                    onClick={() => add(m.key)}
                    aria-label={`Add ${m.label}${noData.has(m.key) ? ", no data yet" : ""}`}
                    className={ADD_CARD}
                  >
                    <span aria-hidden className={ICON}>
                      {STAT_ICON[m.key]}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={cn(NAME, "block")}>{m.label}</span>
                      {noData.has(m.key) && <span className="mt-0.5 block text-xs leading-4 font-medium text-muted-foreground">No data yet</span>}
                    </span>
                    <Plus aria-hidden className="size-6 shrink-0" strokeWidth={2} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {groups.length === 0 && (
          <p className="py-6 text-center text-[15px] leading-[22px] text-pretty text-foreground-secondary">
            {hidden.length ? `No metric matches “${query.trim()}”.` : "Every metric is on Home."}
          </p>
        )}
        <p role="status" className="sr-only">
          {status}
        </p>
      </ResponsiveSheet>
    </>
  )
}
