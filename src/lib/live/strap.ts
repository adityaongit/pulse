// A heart-rate strap (or a band sharing its heart rate) over Web Bluetooth, through the standard Heart Rate service
// (0x180D). Chrome and Edge on Android and desktop have it, on https only; Safari, every iPhone browser and Firefox
// don't. One connection for the whole app, so it lasts as the person moves between screens; a reload ends it.
import * as React from "react"

/** The part of Web Bluetooth used here (TypeScript's DOM types leave it out). */
type Characteristic = EventTarget & { value?: DataView; startNotifications(): Promise<unknown> }
type Device = EventTarget & {
  name?: string
  gatt?: {
    connected: boolean
    connect(): Promise<{ getPrimaryService(s: string): Promise<{ getCharacteristic(c: string): Promise<Characteristic> }> }>
    disconnect(): void
  }
}
type Bluetooth = { requestDevice(o: { filters: { services: string[] }[] }): Promise<Device> }
const bluetooth = (): Bluetooth | undefined => (typeof navigator === "undefined" ? undefined : (navigator as { bluetooth?: Bluetooth }).bluetooth)

export type Strap = {
  /** "lost": it dropped and Pulse is trying again. */
  status: "idle" | "connecting" | "live" | "lost"
  name: string | null
  /** The newest reading and when it came (epoch ms). */
  bpm: number | null
  at: number | null
  error: string | null
}

const IDLE: Strap = { status: "idle", name: null, bpm: null, at: null, error: null }
/** A reading older than this no longer counts as the heart rate now. */
export const FRESH_MS = 10_000
const RETRY_MS = 3_000
const RETRIES = 20

/**
 * One Heart Rate Measurement value. Flags (byte 0): bit 0 = bpm is uint16 (else uint8); bits 1–2 = skin contact (2: none).
 * Null without a reading: too short, off the skin, or the 0 some straps send then.
 */
export function parseHeartRate(v: DataView): number | null {
  if (v.byteLength < 2) return null
  const flags = v.getUint8(0)
  if (((flags >> 1) & 3) === 2) return null
  if (flags & 1 && v.byteLength < 3) return null
  return (flags & 1 ? v.getUint16(1, true) : v.getUint8(1)) || null
}

let state = IDLE
let device: Device | null = null
const listeners = new Set<() => void>()
const beats = new Set<(bpm: number, now: number) => void>()
const set = (patch: Partial<Strap>) => {
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}

export const useStrap = () => React.useSyncExternalStore(subscribe, () => state, () => IDLE)
/** Whether this browser can connect to a strap at all; undefined until it is known (the server can't tell). */
export const useStrapSupport = () => React.useSyncExternalStore<boolean | undefined>(subscribe, () => !!bluetooth(), () => undefined)
/** Calls `fn` with every reading; returns the way to stop. */
export function onBeat(fn: (bpm: number, now: number) => void) {
  beats.add(fn)
  return () => void beats.delete(fn)
}

const onValue = (e: Event) => {
  const v = (e.target as Characteristic).value
  const bpm = v ? parseHeartRate(v) : null
  if (bpm === null) return
  const now = Date.now()
  set({ status: "live", bpm, at: now, error: null })
  beats.forEach((fn) => fn(bpm, now))
}

async function open(d: Device) {
  const server = await d.gatt!.connect()
  const hr = await (await server.getPrimaryService("heart_rate")).getCharacteristic("heart_rate_measurement")
  hr.addEventListener("characteristicvaluechanged", onValue)
  await hr.startNotifications()
}

/** Tries the same strap again for a minute; it may be out of range or have lost skin contact. */
async function onDrop(e: Event) {
  const d = e.target as Device
  if (d !== device) return
  set({ status: "lost" })
  for (let i = 0; i < RETRIES; i++) {
    await new Promise((r) => setTimeout(r, RETRY_MS))
    if (d !== device) return
    try {
      await open(d)
      return device === d ? set({ status: "live" }) : d.gatt?.disconnect()
    } catch {
      // Not back yet.
    }
  }
  device = null
  set({ ...IDLE, error: "The strap disconnected. Connect it again." })
}

/** Opens the browser's device chooser (so it must be called from a tap) and connects to what the person picks. */
export async function connectStrap() {
  const b = bluetooth()
  if (!b || state.status === "connecting") return
  let d: Device
  try {
    d = await b.requestDevice({ filters: [{ services: ["heart_rate"] }] })
  } catch {
    return // Closed the chooser.
  }
  disconnectStrap()
  set({ status: "connecting", name: d.name ?? null })
  device = d
  try {
    await open(d)
    if (device !== d) return d.gatt?.disconnect()
    d.removeEventListener("gattserverdisconnected", onDrop)
    d.addEventListener("gattserverdisconnected", onDrop)
    set({ status: "live" })
  } catch {
    if (device !== d) return // Cancelled, or another one was picked.
    device = null
    set({ ...IDLE, error: "Couldn’t connect. Check that the strap is on and no other app is using it." })
  }
}

export function disconnectStrap() {
  const d = device
  device = null
  d?.gatt?.disconnect()
  set(IDLE)
}
