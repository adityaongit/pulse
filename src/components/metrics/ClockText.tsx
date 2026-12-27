"use client"

import { useClock } from "@/components/shells/ShellStatus"

/** "Ready for hard training around 18:30 in 2 days", in the person's clock format. */
export function ReadyAt({ at, hours }: { at: number; hours: number }) {
  const clock = useClock()
  const days = Math.round(hours / 24)
  return <>{`Ready for hard training around ${clock(at)}${hours >= 24 ? ` in ${days} ${days === 1 ? "day" : "days"}` : ""}`}</>
}

/** A clock time in the person's format, for server components. */
export function ClockSpan({ at, timeZone }: { at: number; timeZone?: string }) {
  return <>{useClock()(at, timeZone)}</>
}
