import { act, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { ShellStatusProvider } from "@/components/shells/ShellStatus"
import { Breathe } from "./Breathe"

const h = vi.hoisted(() => ({ save: vi.fn(async () => ({ ok: true })) }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), back: vi.fn(), push: vi.fn() }), usePathname: () => "/breathe", useSearchParams: () => new URLSearchParams() }))
vi.mock("@/server/actions/breathe", () => ({ saveBreatheSession: h.save }))

const status = { mode: "demo", sync: { state: "ok", lastSuccessAt: 1 }, connection: "connected", today: "2026-10-02", firstDay: "2026-04-06", timeZone: "Asia/Kolkata" } as const
const wrapper = ({ children }: { children: React.ReactNode }) => <ShellStatusProvider value={status}>{children}</ShellStatusProvider>
const T0 = Date.parse("2026-10-02T06:00:00Z")
const later = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
beforeEach(() => {
  vi.useFakeTimers({ now: T0 })
  h.save.mockClear()
})
afterEach(() => vi.useRealTimers())

it("paces a box breath to its end and keeps the session", async () => {
  render(<Breathe log={[]} />, { wrapper })
  fireEvent.click(screen.getByRole("radio", { name: /^Box 4-4-4-4/ }))
  fireEvent.click(screen.getByRole("radio", { name: "1 minute" }))
  fireEvent.click(screen.getByRole("button", { name: "Start" }))
  await later(10)
  expect(screen.getByText("Breathe in")).toBeInTheDocument()
  expect(screen.getByText("4")).toBeInTheDocument()
  expect(screen.getByTestId("breath")).toHaveStyle({ transform: "scale(1)" })
  await later(4_000)
  expect(screen.getByText("Hold")).toBeInTheDocument()
  await later(4_000)
  expect(screen.getByText("Breathe out")).toBeInTheDocument()
  await later(60_000)
  expect(screen.getByRole("region", { name: "Session complete" })).toBeInTheDocument()
  expect(h.save).toHaveBeenCalledExactlyOnceWith({ at: T0, protocol: "box", ms: 64_000, completed: true, hrStart: null, hrEnd: null })
})

it("ended early: kept from 30 seconds, also when the page is left", async () => {
  const { unmount } = render(<Breathe log={[]} />, { wrapper })
  fireEvent.click(screen.getByRole("button", { name: "Start" }))
  await later(10_000)
  fireEvent.click(screen.getByRole("button", { name: "End session" }))
  expect(screen.getByText("Under 30 seconds, so it isn’t kept.")).toBeInTheDocument()
  expect(h.save).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button", { name: "Go again" }))
  await later(40_000)
  unmount()
  expect(h.save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ ms: 40_000, completed: false }))
})
