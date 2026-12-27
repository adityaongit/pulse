import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { expect, it, vi } from "vitest"
import { HOME_MODULES, resolveLayout } from "@/lib/homeLayout"
import { EditHome } from "./EditHome"

const h = vi.hoisted(() => ({ save: vi.fn<(v: unknown) => Promise<unknown>>(async () => ({ ok: true, data: undefined })) }))
vi.mock("@/server/actions/home", () => ({ saveHomeLayout: h.save }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const shown = () => within(screen.getByRole("list", { name: "On Home" })).getAllByRole("button", { name: /^Remove / }).map((b) => b.getAttribute("aria-label")!.slice(7))

it("moves a section by keyboard, hides one, puts one back at the end, saves the order, and resets", async () => {
  render(<EditHome layout={resolveLayout({ order: HOME_MODULES, hidden: ["energy"] })} />)
  fireEvent.click(screen.getByRole("button", { name: "Edit Home" }))
  const handle = await screen.findByRole("button", { name: "Reorder Insights, position 4 of 10" })
  fireEvent.keyDown(handle, { key: "ArrowUp" })
  expect(shown().slice(2, 4)).toEqual(["Insights", "Health Monitor · Stress Monitor"])
  expect(screen.getByRole("button", { name: "Reorder Insights, position 3 of 10" })).toHaveFocus()

  fireEvent.click(screen.getByRole("button", { name: "Remove Health alerts" }))
  expect(screen.getByRole("status")).toHaveTextContent("Health alerts hidden")
  expect(screen.getByRole("button", { name: "Remove Heart rate" })).toHaveFocus()
  fireEvent.click(screen.getByRole("button", { name: "Add Energy Bank" }))
  expect(shown().at(-1)).toBe("Energy Bank")

  fireEvent.click(screen.getByRole("button", { name: "Save" }))
  await waitFor(() =>
    expect(h.save).toHaveBeenCalledExactlyOnceWith({
      order: ["heartRate", "insights", "monitor", "myDay", "tonight", "journal", "dashboard", "strainRecovery", "weekReview", "energy", "alert"],
      hidden: ["alert"],
    }),
  )

  fireEvent.click(await screen.findByRole("button", { name: "Edit Home" }))
  fireEvent.click(await screen.findByRole("button", { name: "Reset" }))
  expect(shown()).toHaveLength(HOME_MODULES.length)
})
