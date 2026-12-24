import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { ActivityCoach } from "./ActivityCoach"

vi.mock("next/link", () => ({ default: ({ children, ...props }: React.ComponentProps<"a">) => <a {...props}>{children}</a> }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it("shows Analyzing…, then the coach's line; the text opens a chat about the activity and the caret expands it", async () => {
  const fetch = vi.fn(async () => Response.json({ text: "Your easiest run this month." }))
  vi.stubGlobal("fetch", fetch)
  render(<ActivityCoach activity={{ kind: "workout", id: "ex/1" }} auto />)
  expect(screen.getByText("Analyzing…")).toBeInTheDocument()
  expect(await screen.findByText("Your easiest run this month.")).toBeInTheDocument()
  expect(screen.getByRole("link")).toHaveAttribute("href", "/coach?workout=ex%2F1")
  fireEvent.click(screen.getByRole("button", { name: "Expand this activity analysis" }))
  expect(screen.getByRole("button", { name: "Collapse this activity analysis" })).toHaveAttribute("aria-expanded", "true")
})

it.each([
  ["a failure", () => Response.json({ error: "provider" }, { status: 502 })],
  ["an empty answer", () => Response.json({ text: " " })],
])("offers to ask after %s", async (_, answer) => {
  vi.stubGlobal("fetch", vi.fn(async () => answer()))
  render(<ActivityCoach activity={{ kind: "sleep", id: "2026-10-02" }} auto />)
  expect(await screen.findByText("Ask Coach about this activity")).toBeInTheDocument()
  expect(screen.queryByRole("button")).not.toBeInTheDocument()
})

it("asks for nothing when the user turned it off", () => {
  const fetch = vi.fn()
  vi.stubGlobal("fetch", fetch)
  render(<ActivityCoach activity={{ kind: "nap", id: "n1" }} auto={false} />)
  expect(screen.getByRole("link", { name: "Ask Coach about this activity" })).toHaveAttribute("href", "/coach?nap=n1")
  expect(fetch).not.toHaveBeenCalled()
})
