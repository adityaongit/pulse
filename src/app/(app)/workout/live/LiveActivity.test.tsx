import { act, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { newRecording, type LiveSetup } from "@/lib/live/recording"
import { setRecording } from "@/lib/live/recorder"
import { ShellStatusProvider } from "@/components/shells/ShellStatus"
import { LiveActivity } from "./LiveActivity"

const h = vi.hoisted(() => ({ save: vi.fn(), replace: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: h.replace, back: vi.fn(), push: vi.fn() }), usePathname: () => "/workout/live", useSearchParams: () => new URLSearchParams() }))
vi.mock("@/server/actions/workouts", () => ({ saveWorkout: h.save }))

const setup: LiveSetup = { maxHr: 190, zones: null, base: { units: 0, steps: 0 }, target: [40, 60], body: null }
const status = { mode: "demo", sync: { state: "ok", lastSuccessAt: 1 }, connection: "connected", today: "2026-10-02", firstDay: "2026-04-06", timeZone: "Asia/Kolkata" } as const
const wrapper = ({ children }: { children: React.ReactNode }) => <ShellStatusProvider value={status}>{children}</ShellStatusProvider>
const T0 = Date.parse("2026-10-02T06:00:00Z")
const stored = () => JSON.parse(localStorage.getItem("pulse-recording:0") ?? "null")
const later = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

beforeEach(() => {
  vi.useFakeTimers({ now: T0 })
  localStorage.clear()
  setRecording(null)
  h.save.mockReset()
  h.replace.mockReset()
})
afterEach(() => vi.useRealTimers())

it("keeps the time without a strap: pauses are left out, and a failed save keeps the recording and its end", async () => {
  render(<LiveActivity setup={setup} />, { wrapper })
  act(() => setRecording(newRecording({ type: "running", showTarget: true, alertZone: null }, T0)))
  expect(screen.getByText(/This browser can’t connect/)).toBeInTheDocument()
  expect(stored().setup).toEqual(setup)
  await later(65_000)
  expect(screen.getByRole("timer")).toHaveTextContent("1:05")

  // Under 2 minutes it can only go on or be discarded.
  fireEvent.click(screen.getByRole("button", { name: "Finish" }))
  expect(screen.getByRole("dialog", { name: "Too short to save" })).toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }))

  await later(115_000)
  fireEvent.click(screen.getByRole("button", { name: "Pause" }))
  await later(600_000)
  expect(screen.getByRole("timer")).toHaveTextContent("3:00")

  h.save.mockRejectedValueOnce(new Error("offline"))
  fireEvent.click(screen.getByRole("button", { name: "Finish" }))
  fireEvent.click(screen.getByRole("button", { name: "Finish activity" }))
  await later(0)
  expect(screen.getByRole("alert")).toHaveTextContent("The recording is kept")
  expect(stored()).not.toBeNull()

  h.save.mockResolvedValueOnce({ ok: true, data: { id: "pulse-1" } })
  fireEvent.click(screen.getByRole("button", { name: "Finish activity" }))
  await later(0)
  expect(h.save).toHaveBeenLastCalledWith({ type: "running", start: T0 / 1000, end: T0 / 1000 + 180 })
  expect(stored()).toBeNull()
  expect(h.replace).toHaveBeenCalledWith("/activity/pulse-1")
})

it("shows Strain, zones and the alert from a strap's readings, and Discard deletes them", async () => {
  const samples = Array.from({ length: 200 }, (_, i) => [i * 1000, 150, 0] as const)
  render(<LiveActivity setup={setup} />, { wrapper })
  act(() => setRecording({ ...newRecording({ type: "running", showTarget: true, alertZone: 2 }, T0 - 200_000), samples: [...samples] }))
  expect(screen.getByText(/^Day strain \d+% · target 40–60%$/)).toBeInTheDocument()
  expect(screen.getByRole("listitem", { name: /^Zone 3 zone, 133 to 151.*100 percent$/ })).toBeInTheDocument()
  expect(screen.getByText(/Calories need your weight/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", { name: "Discard" }))
  fireEvent.click(screen.getAllByRole("button", { name: "Discard" }).at(-1)!)
  await later(0)
  expect(stored()).toBeNull()
  expect(h.replace).toHaveBeenCalledWith("/")
})

it("says when nothing is being recorded", () => {
  render(<LiveActivity setup={setup} />, { wrapper })
  expect(screen.getByText("No activity is being recorded.")).toBeInTheDocument()
})
