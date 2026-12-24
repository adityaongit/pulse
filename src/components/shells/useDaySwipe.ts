import * as React from "react"

/** The finger has to go this far sideways, and no more than this far up or down on the way, to be a swipe (px). */
const ACTIVATE_X = 30
const FAIL_Y = 15
/** Let go past this distance, or faster than this speed, and the day changes. */
const COMMIT_X = 60
const COMMIT_SPEED = 0.5 // px per ms
/** The phone's own back and forward gestures start at the edges. */
const EDGE = 24

/** Sideways drags that belong to what is under the finger: charts, fields, sliders, sheets, anything that pans or scrolls sideways. */
function ownsSwipe(target: EventTarget | null, main: HTMLElement) {
  if (!(target instanceof Element) || target.closest(".recharts-wrapper, input, textarea, select, [contenteditable=true], [role=slider], [role=dialog]")) return true
  for (let el: Element | null = target; el && el !== main; el = el.parentElement) {
    const { touchAction, overflowX } = getComputedStyle(el)
    if (/none|pan-y/.test(touchAction) || (/auto|scroll/.test(overflowX) && el.scrollWidth > el.clientWidth)) return true
  }
  return false
}

/** A finger swiped across the page changes the day: to the left the next one (1), to the right the one before (-1). Touch only; scrolling is never held up. */
export function useDaySwipe(onSwipe: (dir: 1 | -1) => void) {
  React.useEffect(() => {
    const main = document.getElementById("main")
    if (!main) return
    const on = new AbortController()
    let from: { x: number; y: number; t: number } | null = null
    let active = false
    const listen = (type: "touchstart" | "touchmove" | "touchend" | "touchcancel", fn: (e: TouchEvent) => void) =>
      main.addEventListener(type, fn, { passive: true, signal: on.signal })
    listen("touchstart", (e) => {
      const p = e.touches[0]
      active = false
      from = e.touches.length === 1 && p.clientX > EDGE && p.clientX < innerWidth - EDGE && !ownsSwipe(e.target, main) ? { x: p.clientX, y: p.clientY, t: e.timeStamp } : null
    })
    listen("touchmove", (e) => {
      if (!from || active) return
      const p = e.touches[0]
      if (Math.abs(p.clientY - from.y) >= FAIL_Y) from = null
      else if (Math.abs(p.clientX - from.x) >= ACTIVATE_X) active = true
    })
    listen("touchend", (e) => {
      if (from && active) {
        const dx = e.changedTouches[0].clientX - from.x
        if (Math.abs(dx) > COMMIT_X || Math.abs(dx) / Math.max(1, e.timeStamp - from.t) > COMMIT_SPEED) onSwipe(dx < 0 ? 1 : -1)
      }
      from = null
    })
    listen("touchcancel", () => {
      from = null
    })
    return () => on.abort()
  }, [onSwipe])
}
