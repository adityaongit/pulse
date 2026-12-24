"use client"

import * as React from "react"
import { cn } from "@/lib/utils"

const Ctx = React.createContext<{ zone: number | null; toggle: (zone: number) => void } | null>(null)

/** Ties a screen's zone rows to its heart-rate chart: the row pressed lights its zone's stretches on the chart. */
export function ZoneFocus({ children }: { children: React.ReactNode }) {
  const [zone, setZone] = React.useState<number | null>(null)
  const value = React.useMemo(() => ({ zone, toggle: (z: number) => setZone((now) => (now === z ? null : z)) }), [zone])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

/** The zone lit on the chart (0: under Zone 1), or null. */
export const useZoneFocus = () => React.useContext(Ctx)?.zone ?? null

/** One zone's row: a toggle button where a chart listens (ZoneFocus), plain text elsewhere. A zone with no time has nothing to light. */
export function ZoneRowItem({ zone, label, empty, className, children }: { zone: number; label: string; empty: boolean; className: string; children: React.ReactNode }) {
  const focus = React.useContext(Ctx)
  if (!focus)
    return (
      <li aria-label={label} className={className}>
        {children}
      </li>
    )
  return (
    <li className="flex flex-1">
      <button
        type="button"
        aria-label={label}
        aria-pressed={focus.zone === zone}
        disabled={empty}
        onClick={() => focus.toggle(zone)}
        className={cn(className, "text-left ring-inset transition-shadow duration-150 ease-standard outline-none focus-visible:ring-3 focus-visible:ring-ring/50 enabled:hover:ring-1 enabled:hover:ring-foreground/15 aria-pressed:ring-2 aria-pressed:ring-foreground/50")}
      >
        {children}
      </button>
    </li>
  )
}
