"use client"

import * as React from "react"
import { BatteryCharging, BookOpen, CalendarRange, ChartLine, HeartPulse, LayoutList, Lightbulb, Moon, Pencil, Plus, ShieldCheck, Sun, TriangleAlert, type LucideIcon } from "lucide-react"
import { toast } from "sonner"
import { HOME_MODULES, TODAY_ONLY, type HomeLayout, type HomeModule } from "@/lib/homeLayout"
import { saveHomeLayout } from "@/server/actions/home"
import { CAPTION, CARD_BUTTON } from "@/components/metrics/primitives"
import { ResponsiveSheet, SHEET_SECTION } from "@/components/shells/ResponsiveSheet"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { ADD_CARD, ICON, NAME, SortableList, useFocusNext } from "./SortableList"

const MODULE: Record<HomeModule, { label: string; icon: LucideIcon }> = {
  alert: { label: "Health alerts", icon: TriangleAlert },
  heartRate: { label: "Heart rate", icon: HeartPulse },
  monitor: { label: "Health Monitor · Stress Monitor", icon: ShieldCheck },
  insights: { label: "Insights", icon: Lightbulb },
  myDay: { label: "My Day", icon: Sun },
  tonight: { label: "Tonight’s sleep", icon: Moon },
  journal: { label: "My journal", icon: BookOpen },
  energy: { label: "Energy Bank", icon: BatteryCharging },
  dashboard: { label: "My Dashboard", icon: LayoutList },
  strainRecovery: { label: "Strain & recovery", icon: ChartLine },
  weekReview: { label: "Your week in review", icon: CalendarRange },
}
const labelOf = (m: HomeModule) => MODULE[m].label
const iconOf = (m: HomeModule) => {
  const Icon = MODULE[m].icon
  return <Icon />
}

/** Edit Home: which sections Home shows under the dials, and in what order. Reset returns the default; Save stores it. */
export function EditHome({ layout }: { layout: HomeLayout }) {
  const now = layout.order.filter((k) => !layout.hidden.includes(k))
  const [open, setOpen] = React.useState(false)
  const [shown, setShown] = React.useState(now)
  const [saving, setSaving] = React.useState(false)
  const [status, setStatus] = React.useState("")
  const focusNextRef = useFocusNext()
  const hidden = HOME_MODULES.filter((m) => !shown.includes(m))

  const start = () => {
    setShown(now)
    setStatus("")
    setOpen(true)
  }
  const remove = (i: number) => {
    const next = shown.filter((_, j) => j !== i)
    setShown(next)
    setStatus(`${labelOf(shown[i])} hidden`)
    const after = next[Math.min(i, next.length - 1)]
    focusNextRef.current = after ? `home-remove-${after}` : `home-add-${shown[i]}`
  }
  const add = (m: HomeModule) => {
    setShown([...shown, m])
    setStatus(`${labelOf(m)} added at position ${shown.length + 1}`)
    const i = hidden.indexOf(m)
    const after = hidden[i + 1] ?? hidden[i - 1]
    focusNextRef.current = after ? `home-add-${after}` : `home-remove-${m}`
  }
  const reset = () => {
    setShown([...HOME_MODULES])
    setStatus("Home reset to the default layout")
  }
  const save = async () => {
    setSaving(true)
    // Hidden sections keep their place after the shown ones, so putting one back later starts at the end.
    const r = await saveHomeLayout({ order: [...shown, ...hidden], hidden }).catch(() => ({ ok: false as const }))
    setSaving(false)
    if (!r.ok) return void toast.error("Couldn’t save Home. Try again.")
    setOpen(false)
    toast.success("Home saved")
  }

  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={start} className={CARD_BUTTON}>
        <Pencil aria-hidden className="size-4" strokeWidth={2} />
        Edit Home
      </button>
      <ResponsiveSheet
        open={open}
        onOpenChange={setOpen}
        title="Edit Home"
        size="screen"
        footer={
          <Button size="sheet" variant="outline-pill" onClick={save} disabled={saving}>
            {saving ? "Saving…" : "Save"}
          </Button>
        }
      >
        <div className="mt-4 flex items-center justify-between gap-3">
          <h3 id="home-shown" className="text-[22px] leading-7 font-semibold">
            On Home
          </h3>
          <Button
            variant="ghost"
            onClick={reset}
            className="relative -mr-2 h-8 rounded-full px-2 text-xs leading-4 font-bold tracking-[0.1em] text-foreground uppercase after:absolute after:-inset-y-1.5 hover:bg-foreground/[0.06]"
          >
            Reset
          </Button>
        </div>
        {shown.length === 0 ? (
          <p className="py-4 text-[15px] leading-[22px] text-pretty text-foreground-secondary">Nothing under the dials. Add a card below.</p>
        ) : (
          <SortableList
            id="home"
            labelledBy="home-shown"
            noun="section"
            items={shown}
            setItems={setShown}
            labelOf={labelOf}
            iconOf={iconOf}
            noteOf={(m) => TODAY_ONLY.has(m) && <span className={cn(CAPTION, "shrink-0")}>Today only</span>}
            onRemove={remove}
            say={setStatus}
            focusNextRef={focusNextRef}
          />
        )}
        {hidden.length > 0 && (
          <>
            <h3 id="home-hidden" className={cn(SHEET_SECTION, "mt-8")}>
              Hidden
            </h3>
            <ul aria-labelledby="home-hidden" className="mt-3 space-y-3">
              {hidden.map((m) => (
                <li key={m}>
                  <button id={`home-add-${m}`} type="button" aria-label={`Add ${labelOf(m)}`} onClick={() => add(m)} className={ADD_CARD}>
                    <span aria-hidden className={ICON}>
                      {iconOf(m)}
                    </span>
                    <span className={NAME}>{labelOf(m)}</span>
                    <Plus aria-hidden className="size-6 shrink-0" strokeWidth={2} />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        <p role="status" className="sr-only">
          {status}
        </p>
      </ResponsiveSheet>
    </>
  )
}
