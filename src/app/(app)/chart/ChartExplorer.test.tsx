import { act, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import type { ChartDef, ChartSeriesVM } from "@/server/queries/chart"
import { ChartExplorer, type ChartExplorerProps } from "./ChartExplorer"

const nav = vi.hoisted(() => ({ replace: vi.fn(), search: "metric=steps&r=m" }))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace }),
  usePathname: () => "/chart",
  useSearchParams: () => new URLSearchParams(nav.search),
}))

const DAYS = Array.from({ length: 100 }, (_, i) => new Date(Date.UTC(2026, 5, 25 + i)).toISOString().slice(0, 10))
const TODAY = DAYS[99]
const vm = (key: string, value: (i: number) => number): ChartSeriesVM => ({
  key, today: TODAY, days: DAYS, values: DAYS.map((_, i) => value(i)), provisional: DAYS.map(() => false), partial: DAYS.map((_, i) => key === "steps" && i === 99), baseline: null, reference: null,
})
const STEPS: ChartDef = { key: "steps", label: "Steps", group: "Activity", format: "grouped", colorBy: "single", direction: "up", mark: "bar" }
const RHR: ChartDef = { key: "rhr", label: "Resting heart rate", group: "Vitals", unit: "bpm", format: "int", colorBy: "single", direction: "down", mark: "line", day: "hr" }
const props: ChartExplorerProps = {
  groups: [{ group: "Activity", metrics: [{ key: "steps", label: "Steps", day: false }] }, { group: "Vitals", metrics: [{ key: "rhr", label: "Resting heart rate", day: true }] }] as unknown as ChartExplorerProps["groups"],
  def: STEPS, cmp: RHR, series: vm("steps", (i) => 1000 * (i % 10)), cmpSeries: vm("rhr", (i) => 50 + (i % 5)), day: null, cmpDay: null, d: TODAY, today: TODAY,
}

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 600, 300))
})
afterEach(() => {
  vi.restoreAllMocks()
  nav.replace.mockReset()
  document.querySelector("#recharts_measurement_span")?.remove()
})
const pointer = (target: Element | Window, type: string, clientX: number) =>
  act(() => void target.dispatchEvent(new PointerEvent(type, { bubbles: true, isPrimary: true, pointerId: 1, pointerType: "mouse", button: 0, clientX })))

it("shows the month up to the chosen day, moves with a drag and the buttons, and resets", () => {
  const { container } = render(<ChartExplorer {...props} />)
  expect(screen.getByText("Sep 3 – Oct 2")).toBeInTheDocument()
  // Three whole tens of 0 to 9,000, today's running total left out.
  expect(screen.getByText("Average").nextSibling).toHaveTextContent("4,345")
  expect(screen.getByText("High").nextSibling).toHaveTextContent("9,000")
  expect(container.querySelectorAll(".recharts-bar-rectangle").length).toBeGreaterThanOrEqual(30)
  expect(screen.getByRole("button", { name: "Later" })).toBeDisabled()

  fireEvent.click(screen.getByRole("button", { name: "Earlier" }))
  expect(screen.getByText("Aug 4 – Sep 2")).toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", { name: "Reset" }))
  expect(screen.getByText("Sep 3 – Oct 2")).toBeInTheDocument()

  const plot = container.querySelector(".touch-pan-y")!
  pointer(plot, "pointerdown", 200)
  pointer(window, "pointermove", 400)
  pointer(window, "pointerup", 400)
  expect(screen.queryByText("Sep 3 – Oct 2")).not.toBeInTheDocument()
  fireEvent.doubleClick(plot)
  expect(screen.getByText("Sep 3 – Oct 2")).toBeInTheDocument()
})

it("names the compared metric with its average and stops comparing", () => {
  render(<ChartExplorer {...props} />)
  fireEvent.click(screen.getByRole("button", { name: "Stop comparing with Resting heart rate" }))
  expect(nav.replace).toHaveBeenCalledWith("/chart?metric=steps&r=m", { scroll: false })
  expect(screen.getByText(/avg 52 bpm/)).toBeInTheDocument()
})

it("says when a metric has no values", () => {
  render(<ChartExplorer {...props} cmp={null} cmpSeries={null} series={{ ...props.series!, values: DAYS.map(() => null) }} />)
  expect(screen.getByText("No steps recorded yet.")).toBeInTheDocument()
  expect(screen.getByRole("button", { name: "Compare with another metric" })).toBeInTheDocument()
})
