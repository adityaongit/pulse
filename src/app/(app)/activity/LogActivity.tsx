"use client"

import * as React from "react"
import { ChevronDown, ChevronLeft, ChevronRight, Heart, Info, Search, X } from "lucide-react"
import { useRouter, useSearchParams } from "next/navigation"
import { Dialog as DialogPrimitive } from "radix-ui"
import { toast } from "sonner"
import { ACTIVITY_CATEGORIES, ACTIVITY_TYPES, activityType, type ActivityCategory } from "@/lib/activityTypes"
import { FEATURES } from "@/lib/features"
import { formatValue, MISSING } from "@/lib/format"
import { haptic } from "@/lib/haptics"
import { ALERT_ZONES } from "@/lib/live/hrAlert"
import { setRecording, useRecording } from "@/lib/live/recorder"
import { newRecording } from "@/lib/live/recording"
import { useStrap, useStrapSupport } from "@/lib/live/strap"
import { wall } from "@/lib/time"
import { cn } from "@/lib/utils"
import { saveWorkout } from "@/server/actions/workouts"
import type { ActivityKind } from "@/server/queries/types"
import { ACTIVITY_ICON } from "@/components/metrics/activityIcon"
import { ResponsiveSheet, SHEET_SECTION } from "@/components/shells/ResponsiveSheet"
import { useShellCalendar } from "@/components/shells/ShellStatus"
import { closeSheet } from "@/components/shells/SheetTrigger"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { StrapControl } from "./StrapControl"

/** The catalogue type a recent workout kind stands for, for Select Activity's "Most recent". */
const RECENT_TYPE: Partial<Record<ActivityKind, string>> = { walk: "walking", run: "running", strength: "weightlifting", ride: "cycling" }

type Tab = "all" | ActivityCategory

/**
 * Select Activity (activity-add-type-picker, activity-start-type-picker): search, All / Strain / Recovery, then "Most recent" (the kinds of
 * the last 30 days' workouts) over "All A-Z", each a card with the activity's icon and its name in caps.
 */
export function SelectActivity({ recent, onSelect }: { recent: ActivityKind[]; onSelect: (key: string) => void }) {
  const [query, setQuery] = React.useState("")
  const [tab, setTab] = React.useState<Tab>("all")
  const q = query.trim().toLowerCase()
  const fits = (key: string) => {
    const a = activityType(key)!
    return (tab === "all" || a.category === tab) && (!q || a.label.toLowerCase().includes(q))
  }
  const sections = [
    { key: "recent", title: "Most recent", keys: recent.flatMap((k) => RECENT_TYPE[k] ?? []).filter(fits) },
    { key: "az", title: "All A-Z", keys: ACTIVITY_TYPES.map((a) => a.key).filter(fits) },
  ]
  return (
    <div>
      <div className="relative">
        <Search aria-hidden strokeWidth={1.75} className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search for activities"
          aria-label="Search for activities"
          autoComplete="off"
          className="h-12 rounded-xl bg-foreground/[0.06] pl-11 text-base"
        />
      </div>
      <ToggleGroup type="single" value={tab} onValueChange={(v) => v && setTab(v as Tab)} aria-label="Category" spacing={0} className="mt-3 gap-1">
        {[{ key: "all", label: "All" }, ...ACTIVITY_CATEGORIES].map((c) => (
          <ToggleGroupItem
            key={c.key}
            value={c.key}
            className="relative h-11 rounded-none! bg-transparent! px-2.5 text-xs leading-4 font-bold tracking-[0.1em] text-muted-foreground uppercase after:absolute after:inset-x-2.5 after:bottom-1.5 after:h-0.5 after:rounded-full after:bg-foreground after:opacity-0 after:transition-opacity data-[state=on]:text-foreground data-[state=on]:after:opacity-100"
          >
            {c.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {sections.map(
        (s) =>
          s.keys.length > 0 && (
            <section key={s.key} aria-labelledby={`activities-${s.key}`} className="mt-4">
              <h3 id={`activities-${s.key}`} className={SHEET_SECTION}>
                {s.title}
              </h3>
              <ul className="mt-3 space-y-2">
                {s.keys.map((key) => {
                  const a = activityType(key)!
                  const Icon = ACTIVITY_ICON[a.kind]
                  return (
                    <li key={key}>
                      <button
                        type="button"
                        onClick={() => onSelect(key)}
                        className="flex h-14 w-full items-center gap-4 rounded-xl bg-foreground/[0.07] px-4 text-left text-[13px] leading-4 font-bold tracking-[0.1em] uppercase outline-none transition-[background-color,scale] duration-150 ease-standard hover:bg-foreground/10 focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-[0.98]"
                      >
                        <Icon aria-hidden strokeWidth={1.75} className="size-6 text-muted-foreground" />
                        {a.label}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </section>
          )
      )}
      {sections.every((s) => !s.keys.length) && <p className="py-8 text-center text-[15px] leading-[22px] text-foreground-secondary">No activities match “{query.trim()}”.</p>}
    </div>
  )
}

/** Wall-clock text of a datetime-local input, moved by minutes. */
const plusMin = (at: string, min: number) => (Number.isNaN(Date.parse(`${at}Z`)) ? "" : new Date(Date.parse(`${at}Z`) + min * 60_000).toISOString().slice(0, 16))
const minutesBetween = (a: string, b: string) => Math.round((Date.parse(`${b}Z`) - Date.parse(`${a}Z`)) / 60_000)
/** A typed figure, comma or point; undefined when empty, NaN when it isn't a number. */
const figure = (s: string) => (s.trim() ? Number(s.trim().replace(",", ".")) : undefined)

const FIELD_ROW = "flex min-h-14 items-center justify-between gap-3 px-1"
const FIELD_LABEL = "text-[17px] leading-6 font-normal"
const FIELD = "h-11 min-w-0 rounded-lg bg-foreground/[0.07] px-3 font-numeric text-[15px] font-semibold text-foreground tabular-nums outline-none focus-visible:ring-3 focus-visible:ring-ring/50"

const FAILED = "Could not save the workout. Try again."

/** An hour ending now, or at noon when Home shows a past day. */
function blankActivity(timeZone: string | undefined, day: string | null) {
  const w = wall(Date.now() / 1000, timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone)
  const end = day && day < w.day ? `${day}T13:00` : `${w.day}T${w.time.slice(0, 5)}`
  return { type: null as string | null, start: plusMin(end, -60), end, minutes: "60", title: "", km: "", kcal: "" }
}

/**
 * Add Activity (activity-add-form-empty): the activity, its start and its end or duration, and what else is known. The
 * workout is kept in Pulse and scores like a synced one; the wear-location question has no Fitbit counterpart.
 */
function AddActivitySheet({ open, onOpenChange, recent, day }: { open: boolean; onOpenChange: (o: boolean) => void; recent: ActivityKind[]; day: string | null }) {
  const { timeZone } = useShellCalendar()
  const [f, setF] = React.useState(() => blankActivity(timeZone, day))
  const [picking, setPicking] = React.useState(false)
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  // Each opening starts from a blank form at the time it opens.
  const [was, setWas] = React.useState(open)
  if (open !== was) {
    setWas(open)
    if (open) {
      setF(blankActivity(timeZone, day))
      setPicking(false)
      setError(null)
    }
  }
  const a = f.type ? activityType(f.type) : undefined
  const Icon = a ? ACTIVITY_ICON[a.kind] : ACTIVITY_ICON.workout
  const set = (patch: Partial<typeof f>) => {
    setF({ ...f, ...patch })
    setError(null)
  }
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!f.type) return
    const [distanceKm, kcal] = [figure(f.km), figure(f.kcal)]
    if (Number.isNaN(distanceKm)) return setError("Distance is a number, like 5.2")
    if (Number.isNaN(kcal)) return setError("Calories is a number, like 320")
    setSaving(true)
    setError(null)
    const r = await saveWorkout({ type: f.type, start: f.start, end: f.end, title: f.title, distanceKm, kcal }).catch(() => ({ ok: false as const, error: FAILED }))
    setSaving(false)
    if (!r.ok) return setError(r.error)
    toast.success("Activity added")
    onOpenChange(false)
  }
  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={onOpenChange}
      title={picking ? "Select activity" : "Add activity"}
      size="screen"
      footer={
        !picking && (
          <>
            {error && (
              <p role="alert" className="text-center text-[13px] leading-[18px] font-medium text-recovery-red-text">
                {error}
              </p>
            )}
            <Button size="sheet" type="submit" form="add-activity-form" disabled={!a || !f.start || !f.end || saving}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </>
        )
      }
    >
      {picking ? (
        <>
          <Button variant="ghost" size="touch" onClick={() => setPicking(false)} className="-ml-2 mb-2 gap-1 px-2 text-muted-foreground">
            <ChevronLeft aria-hidden strokeWidth={2} className="size-5" />
            Back
          </Button>
          <SelectActivity
            recent={recent}
            onSelect={(type) => {
              set({ type })
              setPicking(false)
            }}
          />
        </>
      ) : (
        <form id="add-activity-form" onSubmit={save} className="space-y-7">
          <p className="flex gap-3 rounded-xl bg-strain/15 px-4 py-3 text-[15px] leading-[22px] text-pretty text-strain-text">
            <Info aria-hidden strokeWidth={1.75} className="mt-0.5 size-5 shrink-0" />
            Your band’s heart rate over this time gives the activity its Strain. It is kept in Pulse, not sent to Fitbit.
          </p>
          <button
            type="button"
            onClick={() => setPicking(true)}
            className="flex h-16 w-full items-center gap-4 rounded-xl bg-foreground/[0.07] px-4 text-left text-[13px] leading-4 font-bold tracking-[0.1em] uppercase outline-none hover:bg-foreground/10 focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <Icon aria-hidden strokeWidth={1.75} className="size-7 text-muted-foreground" />
            <span className="flex-1">{a?.label ?? "Select activity"}</span>
            <ChevronRight aria-hidden strokeWidth={2} className="size-5" />
          </button>
          <section aria-labelledby="add-activity-time" className="space-y-2">
            <h3 id="add-activity-time" className={SHEET_SECTION}>
              Time
            </h3>
            <div className={FIELD_ROW}>
              <Label htmlFor="activity-start" className={FIELD_LABEL}>
                Start time
              </Label>
              {/* The end keeps its distance: the length is usually what is known. */}
              <input id="activity-start" type="datetime-local" required value={f.start} onChange={(e) => set({ start: e.target.value, ...(e.target.value && +f.minutes > 0 && { end: plusMin(e.target.value, +f.minutes) }) })} className={FIELD} />
            </div>
            <div className={FIELD_ROW}>
              <Label htmlFor="activity-minutes" className={FIELD_LABEL}>
                Duration <span className="text-[13px] text-muted-foreground">min</span>
              </Label>
              <input
                id="activity-minutes"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={f.minutes}
                onChange={(e) => {
                  const minutes = e.target.value.replace(/\D/g, "").slice(0, 4)
                  set({ minutes, ...(+minutes > 0 && { end: plusMin(f.start, +minutes) }) })
                }}
                className={cn(FIELD, "w-24 text-right")}
              />
            </div>
            <div className={FIELD_ROW}>
              <Label htmlFor="activity-end" className={FIELD_LABEL}>
                End time
              </Label>
              <input
                id="activity-end"
                type="datetime-local"
                required
                value={f.end}
                onChange={(e) => {
                  const min = minutesBetween(f.start, e.target.value)
                  set({ end: e.target.value, minutes: min > 0 ? String(min) : "" })
                }}
                className={FIELD}
              />
            </div>
            {f.start && f.end && f.end <= f.start && (
              <p role="alert" className="px-1 text-xs leading-4 font-medium text-recovery-red-text">
                End after the start.
              </p>
            )}
          </section>
          <section aria-labelledby="add-activity-more" className="space-y-2">
            <h3 id="add-activity-more" className={SHEET_SECTION}>
              Optional
            </h3>
            {(
              [
                { id: "activity-title", key: "title", label: "Name", unit: "", inputMode: "text", placeholder: a?.label ?? "", wide: true },
                { id: "activity-km", key: "km", label: "Distance", unit: "km", inputMode: "decimal", placeholder: "", wide: false },
                { id: "activity-kcal", key: "kcal", label: "Calories", unit: "kcal", inputMode: "numeric", placeholder: "", wide: false },
              ] as const
            ).map((x) => (
              <div key={x.id} className={FIELD_ROW}>
                <Label htmlFor={x.id} className={FIELD_LABEL}>
                  {x.label} {x.unit && <span className="text-[13px] text-muted-foreground">{x.unit}</span>}
                </Label>
                <input
                  id={x.id}
                  type="text"
                  inputMode={x.inputMode}
                  autoComplete="off"
                  maxLength={x.wide ? 80 : 8}
                  placeholder={x.placeholder}
                  value={f[x.key]}
                  onChange={(e) => set({ [x.key]: e.target.value })}
                  className={cn(FIELD, x.wide ? "w-52" : "w-24 text-right")}
                />
              </div>
            ))}
          </section>
        </form>
      )}
    </ResponsiveSheet>
  )
}

/** The heart-rate alert's zone, remembered for the next activity on this device. */
const ALERT_KEY = "pulse-hr-alert"
function savedAlert() {
  try {
    return localStorage.getItem(ALERT_KEY) ?? "off"
  } catch {
    return "off"
  }
}

/**
 * Start Activity (activity-start-live-map): the activity with a picker, the strap's live heart rate in a large strain-blue circle,
 * the heart-rate alert, today's Strain Target with its toggle, and Start activity. The timer needs no strap. The
 * reference's Track route is left out: Pulse records no location.
 */
function StartActivitySheet({ open, onOpenChange, recent, strainTarget }: { open: boolean; onOpenChange: (o: boolean) => void; recent: ActivityKind[]; strainTarget: [number, number] | null }) {
  const router = useRouter()
  const recording = useRecording()
  const strap = useStrap()
  const supported = useStrapSupport()
  const [type, setType] = React.useState(() => RECENT_TYPE[recent[0]] ?? "walking")
  const [picking, setPicking] = React.useState(false)
  const [target, setTarget] = React.useState(true)
  const [picked, setPicked] = React.useState<string | null>(null)
  const alert = picked ?? (supported ? savedAlert() : "off")
  const a = activityType(type)!
  const Icon = ACTIVITY_ICON[a.kind]
  const bpm = strap.status === "live" ? strap.bpm : null
  const start = () => {
    // One at a time: the button leads back to the one under way.
    if (!recording) setRecording(newRecording({ type, showTarget: target && !!strainTarget, alertZone: Number(alert) || null }, Date.now()))
    haptic()
    // In place of the sheet's own history entry, so Back leaves the live screen for where Start was pressed.
    router.replace("/workout/live")
  }
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => {
            // Focus the screen itself, not a ring on the X (as the full-screen sheets do).
            e.preventDefault()
            ;(e.currentTarget as HTMLElement).focus()
          }}
          className="fixed inset-0 z-50 flex flex-col bg-[radial-gradient(circle_at_50%_35%,var(--strain-deep),var(--background)_70%)] pt-[env(safe-area-inset-top)] text-foreground outline-none"
        >
          <div className="bg-background/80">
            <div className="mx-auto flex w-full max-w-[640px] items-center gap-2 px-2 py-2">
              <DialogPrimitive.Close asChild>
                <Button variant="ghost" size="icon-touch" aria-label="Close">
                  <X aria-hidden strokeWidth={1.75} className="size-[22px]" />
                </Button>
              </DialogPrimitive.Close>
              <DialogPrimitive.Title className="sr-only">Start activity</DialogPrimitive.Title>
              <button
                type="button"
                aria-label={`${a.label}. Choose another activity`}
                aria-expanded={picking}
                onClick={() => setPicking((p) => !p)}
                className="flex h-11 flex-1 items-center gap-3 rounded-lg px-2 text-[15px] leading-5 font-bold tracking-[0.1em] uppercase outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <Icon aria-hidden strokeWidth={1.75} className="size-6" />
                <span className="flex-1 text-left">{a.label}</span>
                <ChevronDown aria-hidden strokeWidth={2} className={cn("size-5 transition-[rotate] duration-200 ease-standard", picking && "rotate-180")} />
              </button>
            </div>
          </div>
          {picking ? (
            <div className="min-h-0 flex-1 overflow-y-auto bg-background/95 py-4">
              <div className="mx-auto max-w-[640px] px-4">
                <SelectActivity
                  recent={recent}
                  onSelect={(k) => {
                    setType(k)
                    setPicking(false)
                  }}
                />
              </div>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
              <div className="grid flex-1 place-items-center py-6">
                <div role="img" aria-label={bpm === null ? "No heart rate yet" : `Heart rate ${bpm} beats per minute`} className="grid size-50 place-items-center rounded-full bg-strain text-center text-on-strain">
                  <div>
                    <Heart aria-hidden fill="currentColor" strokeWidth={0} className="mx-auto size-8" />
                    <p className="font-numeric text-[72px] leading-none font-bold tabular-nums">{bpm ?? MISSING}</p>
                  </div>
                </div>
              </div>
              <div className="rounded-t-[28px] bg-sheet shadow-sheet">
                <div className="mx-auto max-w-[640px] space-y-4 px-4 pt-5 pb-[max(env(safe-area-inset-bottom),16px)]">
                  <StrapControl without="The timer works without one: your band’s heart rate scores the activity after the next sync." />
                  {supported && (
                    <div className="space-y-2">
                      <p id="hr-alert" className="text-xs leading-4 font-bold tracking-[0.1em] uppercase">
                        Heart-rate alert
                      </p>
                      <ToggleGroup
                        type="single"
                        value={alert}
                        onValueChange={(v) => {
                          if (!v) return
                          setPicked(v)
                          try {
                            localStorage.setItem(ALERT_KEY, v)
                          } catch {
                            // Storage is blocked: not remembered.
                          }
                        }}
                        aria-labelledby="hr-alert"
                        spacing={1}
                        className="w-full"
                      >
                        {["off", ...ALERT_ZONES.map(String)].map((z) => (
                          <ToggleGroupItem key={z} value={z} aria-label={z === "off" ? "Off" : `Zone ${z}`} className="h-11 flex-1 rounded-lg bg-foreground/[0.07] text-[13px] font-bold data-[state=on]:bg-foreground data-[state=on]:text-background">
                            {z === "off" ? "Off" : `Z${z}`}
                          </ToggleGroupItem>
                        ))}
                      </ToggleGroup>
                      <p className="text-[13px] leading-[18px] text-pretty text-muted-foreground">
                        {alert === "off"
                          ? "Pick a zone and Pulse alerts you when you leave it. Needs the strap."
                          : "Alerts after 10 seconds outside the zone, at most once a minute. Where the device vibrates: one long buzz below it, three short above."}
                      </p>
                    </div>
                  )}
                  <div className="flex min-h-11 items-center gap-4">
                    <span className="font-numeric text-xl leading-7 font-bold tabular-nums">
                      {strainTarget ? `${formatValue("int", strainTarget[0])}–${formatValue("pct", strainTarget[1])}` : MISSING}
                    </span>
                    <Label htmlFor="start-target" className="flex-1 text-xs leading-4 font-bold tracking-[0.1em] uppercase">
                      Strain target
                    </Label>
                    <Switch id="start-target" checked={target && !!strainTarget} onCheckedChange={setTarget} disabled={!strainTarget} />
                  </div>
                  <Button size="sheet" onClick={start}>
                    {recording ? "Resume activity" : "Start activity"}
                  </Button>
                </div>
              </div>
            </div>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

/**
 * The activity flows, mounted once in the app layout: `?add-activity=1` opens Add Activity and `?start-activity=1` Start
 * Activity over the current screen.
 */
export function ActivitySheets({ recent, strainTarget }: { recent: ActivityKind[]; strainTarget: [number, number] | null }) {
  const params = useSearchParams()
  return (
    <>
      {FEATURES.logActivity && <AddActivitySheet open={params.has("add-activity")} onOpenChange={(o) => !o && closeSheet("add-activity")} recent={recent} day={params.get("d")} />}
      {FEATURES.startActivity && (
        <StartActivitySheet open={params.has("start-activity")} onOpenChange={(o) => !o && closeSheet("start-activity")} recent={recent} strainTarget={strainTarget} />
      )}
    </>
  )
}
