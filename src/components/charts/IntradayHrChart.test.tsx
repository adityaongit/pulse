import { act, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { IntradayHrChart } from "./IntradayHrChart"

afterEach(() => {
  vi.restoreAllMocks()
  document.querySelector("#recharts_measurement_span")?.remove()
})

const START = Date.parse("2026-10-01T00:00:00Z")
const DAY = { points: Array.from({ length: 1441 }, (_, i) => ({ t: START + i * 60_000, bpm: 60 + (i % 40) })) }

// The plot runs from 32 px (the axis) to 28 px short of the right edge: 300 px for 24 hours.
function chart() {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 360, 200))
  const { container } = render(<IntradayHrChart data={{ value: DAY, reason: null, provisional: false }} />)
  return container.querySelector<HTMLElement>(".touch-pan-y")!
}
const pointer = (target: Element | Window, type: string, clientX: number, init: PointerEventInit = {}) =>
  act(() => void target.dispatchEvent(new PointerEvent(type, { bubbles: true, isPrimary: true, pointerId: 1, pointerType: "mouse", button: 0, clientX, ...init })))

it("zooms into a dragged range and back out with the reset button", () => {
  const plot = chart()
  pointer(plot, "pointerdown", 107)
  pointer(window, "pointermove", 182)
  expect(screen.queryByRole("button", { name: /Reset zoom/ })).not.toBeInTheDocument()
  pointer(window, "pointerup", 182)
  // A quarter to half of the day: six hours, whatever the machine's time zone.
  const reset = screen.getByRole("button", { name: /Reset zoom/ })
  const [from, to] = [...reset.textContent!.matchAll(/(\d+):\d\d/g)].map((m) => Number(m[1]))
  expect((to - from + 24) % 12).toBe(6)
  fireEvent.click(reset)
  expect(screen.queryByRole("button", { name: /Reset zoom/ })).not.toBeInTheDocument()
})

it("leaves a tap, and a drag the browser takes for scrolling, alone", () => {
  const plot = chart()
  pointer(plot, "pointerdown", 107)
  pointer(window, "pointerup", 109)
  pointer(plot, "pointerdown", 107, { pointerType: "touch" })
  pointer(window, "pointermove", 182, { pointerType: "touch" })
  pointer(window, "pointercancel", 182, { pointerType: "touch" })
  expect(screen.queryByRole("button", { name: /Reset zoom/ })).not.toBeInTheDocument()
})
