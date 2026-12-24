import * as React from "react"
import { clampStart, zoomViewport } from "@/lib/chartmath"

export type Viewport = { start: number; span: number }
type Options = {
  view: Viewport
  extent: { min: number; max: number; minSpan: number }
  /** Px between the box's sides and the plot's (the axes). */
  left: number
  right: number
  /** The window as a gesture moves it. */
  onMove: (v: Viewport) => void
  /** Where a gesture left the window; null when it was a tap, a scroll or a finger reading values. */
  onEnd: (v: Viewport | null) => void
}

/** A finger held this long before it moves reads values off the chart instead of panning it. */
const HOLD_MS = 250

/**
 * Drag to pan, pinch or Ctrl/Cmd + wheel to zoom the window of a chart drawn in `box` (give it `touch-action: pan-y`, so a
 * vertical drag stays a scroll). Recharts keeps hearing the same events, so its tooltip works between gestures.
 */
export function usePanZoom(box: React.RefObject<HTMLElement | null>, options: Options) {
  const latest = React.useRef(options)
  React.useEffect(() => {
    latest.current = options
  })
  React.useEffect(() => {
    const el = box.current
    if (!el) return
    const on = new AbortController()
    const listen = <T extends Event>(target: EventTarget, type: string, fn: (e: T) => void) => target.addEventListener(type, fn as EventListener, { signal: on.signal, passive: false })
    const fingers = new Map<number, number>()
    // Where the fingers were, and the window then, each time one lands or lifts.
    let from: { view: Viewport; mid: number; gap: number; at: number } | null = null
    let now: Viewport | null = null

    const plot = () => {
      const r = el.getBoundingClientRect()
      const { left, right } = latest.current
      return { left: r.left + left, width: Math.max(1, r.width - left - right) }
    }
    const hand = () => {
      const xs = [...fingers.values()]
      return { mid: xs.reduce((a, b) => a + b, 0) / xs.length, gap: xs.length > 1 ? Math.max(20, Math.abs(xs[0] - xs[1])) : 0 }
    }
    const grab = (at: number) => {
      from = fingers.size ? { view: now ?? latest.current.view, ...hand(), at } : null
    }
    const finish = (v: Viewport | null) => {
      fingers.clear()
      from = now = null
      latest.current.onEnd(v)
    }
    /** `view` zoomed `scale`x about the px `mid`, then moved so what was there is under `to`. */
    const moved = (view: Viewport, scale: number, mid: number, to: number): Viewport => {
      const { left, width } = plot()
      const { min, max, minSpan } = latest.current.extent
      const z = zoomViewport(view.start, view.span, view.start + ((mid - left) / width) * view.span, scale, min, max, minSpan)
      return { start: clampStart(z.start - ((to - mid) / width) * z.span, z.span, min, max), span: z.span }
    }

    listen<PointerEvent>(el, "pointerdown", (e) => {
      if (e.button !== 0 || fingers.size > 1) return
      fingers.set(e.pointerId, e.clientX)
      grab(e.timeStamp)
    })
    listen<PointerEvent>(window, "pointermove", (e) => {
      if (!from || !fingers.has(e.pointerId)) return
      if (!now && !from.gap) {
        if (Math.abs(e.clientX - from.mid) < 8) return
        if (e.pointerType === "touch" && e.timeStamp - from.at > HOLD_MS) return finish(null)
      }
      fingers.set(e.pointerId, e.clientX)
      const { mid, gap } = hand()
      now = moved(from.view, from.gap ? gap / from.gap : 1, from.mid, mid)
      latest.current.onMove(now)
    })
    listen<PointerEvent>(window, "pointerup", (e) => {
      if (!fingers.delete(e.pointerId)) return
      if (fingers.size) grab(e.timeStamp)
      else finish(now)
    })
    listen<PointerEvent>(window, "pointercancel", (e) => {
      if (fingers.has(e.pointerId)) finish(now)
    })
    listen<WheelEvent>(el, "wheel", (e) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      latest.current.onEnd(moved(latest.current.view, Math.exp(-e.deltaY / 200), e.clientX, e.clientX))
    })
    return () => on.abort()
  }, [box])
}
