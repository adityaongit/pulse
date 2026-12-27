// The activity being recorded in this browser. It lives in localStorage, per account, so a reload, a closed tab or a
// phone that ran out of memory never loses it; leaving the live screen never stops it. While a strap is connected its
// readings are added here, whichever screen is open.
import * as React from "react"
import { useOptionalShellStatus } from "@/components/shells/ShellStatus"
import { ALERT_PATTERN, alertBand, nextAlert, NO_ALERT, type AlertState } from "./hrAlert"
import { addReading, parseRecording, type Recording } from "./recording"
import { onBeat } from "./strap"

/** Readings arrive every second; storage is written at most this often between other changes. */
const WRITE_MS = 10_000

let key: string | null = null
let rec: Recording | null = null
let alert: AlertState = NO_ALERT
let writtenAt = 0
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

function read(k: string) {
  try {
    return parseRecording(localStorage.getItem(k))
  } catch {
    return null // Storage is blocked: the recording lasts as long as the page.
  }
}

function write() {
  if (!key) return
  writtenAt = Date.now()
  try {
    if (rec) localStorage.setItem(key, JSON.stringify(rec))
    else localStorage.removeItem(key)
  } catch {
    // Storage is full or blocked: the recording lasts as long as the page.
  }
}

/** Points the recorder at an account's recording. Idempotent, so a render may call it. */
function open(userId: number) {
  const k = `pulse-recording:${userId}`
  if (k === key) return
  key = k
  rec = read(k)
  alert = NO_ALERT
}

/** Replaces the recording (null: finished or discarded) and stores it at once. */
export function setRecording(next: Recording | null) {
  rec = next
  if (!next || next.runAt === null) alert = NO_ALERT
  write()
  emit()
}
export const updateRecording = (fn: (r: Recording) => Recording) => rec && setRecording(fn(rec))

if (typeof window !== "undefined") {
  onBeat((bpm, now) => {
    if (!rec || rec.runAt === null) return
    rec = addReading(rec, bpm, now)
    if (rec.alertZone && rec.setup) {
      const next = nextAlert(alert, bpm, alertBand(rec.alertZone, rec.setup.maxHr, rec.setup.zones), now)
      alert = next.state
      if (next.fire && alert.cue) navigator.vibrate?.(ALERT_PATTERN[alert.cue])
    }
    if (now - writtenAt >= WRITE_MS) write()
    emit()
  })
  window.addEventListener("pagehide", () => rec?.samples.length && write())
  // Another tab changed it: follow.
  window.addEventListener("storage", (e) => {
    if (e.key !== key) return
    rec = parseRecording(e.newValue)
    emit()
  })
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}

/** The recording under way, or null; undefined until the browser has been asked. */
export function useRecording(): Recording | null | undefined {
  const userId = useOptionalShellStatus()?.userId ?? 0
  return React.useSyncExternalStore(subscribe, () => (open(userId), rec), () => undefined)
}

/** Which side of the alert's zone the heart rate has stayed on; null inside it. */
export const useAlertCue = () => React.useSyncExternalStore(subscribe, () => alert.cue, () => null)
