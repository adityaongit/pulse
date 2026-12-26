import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { beforeEach, expect, it, vi } from "vitest"
import { setRecording } from "@/lib/live/recorder"
import { ActivitySheets, SelectActivity } from "./LogActivity"

const h = vi.hoisted(() => ({ params: "", save: vi.fn(), replace: vi.fn() }))
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(h.params), useRouter: () => ({ replace: h.replace }) }))
vi.mock("@/server/actions/workouts", () => ({ saveWorkout: h.save }))
vi.mock("@/components/shells/ShellStatus", async (orig) => ({ ...(await orig<object>()), useShellCalendar: () => ({ today: "2026-10-02", timeZone: "Asia/Kolkata", timeFormat: "24" }) }))

beforeEach(() => {
  localStorage.clear()
  setRecording(null)
  h.save.mockReset()
  h.replace.mockReset()
})

it("Select Activity lists recent kinds first, then A to Z, and filters by tab and search", () => {
  const onSelect = vi.fn()
  render(<SelectActivity recent={["run", "strength", "workout"]} onSelect={onSelect} />)
  const recent = screen.getByRole("region", { name: "Most recent" })
  expect(within(recent).getAllByRole("button").map((b) => b.textContent)).toEqual(["Running", "Weightlifting"])
  fireEvent.click(screen.getByRole("radio", { name: "Recovery" }))
  expect(screen.queryByRole("region", { name: "Most recent" })).not.toBeInTheDocument()
  expect(within(screen.getByRole("region", { name: "All A-Z" })).getAllByRole("button").map((b) => b.textContent)).toContain("Yoga")
  fireEvent.click(screen.getByRole("radio", { name: "All" }))
  fireEvent.change(screen.getByRole("searchbox", { name: "Search for activities" }), { target: { value: "ten" } })
  fireEvent.click(screen.getByRole("button", { name: "Table tennis" }))
  expect(onSelect).toHaveBeenCalledWith("table_tennis")
})

it("Add Activity: a duration moves the end, the form goes to the server as typed, and a refusal is shown", async () => {
  h.params = "add-activity=1&d=2026-10-01"
  render(<ActivitySheets recent={["run"]} strainTarget={null} />)
  const save = screen.getByRole("button", { name: "Save" })
  expect(save).toBeDisabled()
  fireEvent.click(screen.getByRole("button", { name: "Select activity" }))
  fireEvent.click(within(screen.getByRole("region", { name: "Most recent" })).getByRole("button", { name: "Running" }))

  fireEvent.change(screen.getByLabelText("Start time"), { target: { value: "2026-10-01T07:00" } })
  expect(screen.getByLabelText("End time")).toHaveValue("2026-10-01T08:00")
  fireEvent.change(screen.getByLabelText(/Duration/), { target: { value: "45" } })
  expect(screen.getByLabelText("End time")).toHaveValue("2026-10-01T07:45")
  fireEvent.change(screen.getByLabelText("End time"), { target: { value: "2026-10-01T07:50" } })
  expect(screen.getByLabelText(/Duration/)).toHaveValue("50")

  fireEvent.change(screen.getByLabelText(/Distance/), { target: { value: "far" } })
  fireEvent.submit(document.getElementById("add-activity-form")!)
  expect(await screen.findByRole("alert")).toHaveTextContent("Distance is a number")
  expect(h.save).not.toHaveBeenCalled()

  h.save.mockResolvedValue({ ok: false, error: "There’s already an activity at this time" })
  fireEvent.change(screen.getByLabelText(/Distance/), { target: { value: "7,4" } })
  fireEvent.submit(document.getElementById("add-activity-form")!)
  expect(await screen.findByText("There’s already an activity at this time")).toBeInTheDocument()
  expect(h.save).toHaveBeenCalledWith({ type: "running", start: "2026-10-01T07:00", end: "2026-10-01T07:50", title: "", distanceKm: 7.4, kcal: undefined })
})

it("Start Activity records without a strap, says the browser can't use one, and never starts a second over the first", async () => {
  h.params = "start-activity=1"
  render(<ActivitySheets recent={["run"]} strainTarget={[40, 60]} />)
  expect(screen.getByText(/This browser can’t connect to a heart-rate strap/)).toBeInTheDocument()
  expect(screen.queryByText("Heart-rate alert")).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", { name: "Start activity" }))
  expect(h.replace).toHaveBeenCalledWith("/workout/live")
  const stored = () => JSON.parse(localStorage.getItem("pulse-recording:0")!)
  const first = stored()
  expect(first).toMatchObject({ type: "running", showTarget: true, alertZone: null })
  fireEvent.click(await screen.findByRole("button", { name: "Resume activity" }))
  await waitFor(() => expect(h.replace).toHaveBeenCalledTimes(2))
  expect(stored()).toEqual(first)
  act(() => setRecording(null))
})
