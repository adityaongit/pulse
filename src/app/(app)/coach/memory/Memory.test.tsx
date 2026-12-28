import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { expect, it, vi } from "vitest"
import { Memory } from "./Memory"

const h = vi.hoisted(() => ({ save: vi.fn(async () => ({ ok: true, data: undefined })), forget: vi.fn(async () => ({ ok: true, data: undefined })) }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@/server/actions/coach", () => ({ saveMemoryAction: h.save, forgetMemoriesAction: h.forget, setRememberAction: vi.fn() }))

it("edits a live fact, only deletes an expired one, and asks before deleting", async () => {
  render(
    <Memory
      on
      rows={[
        { id: "a", text: "Sore knee", state: "active", until: "2026-10-09", inUse: true },
        { id: "b", text: "Had a cold", state: "expired", until: "2026-01-01", inUse: false },
      ]}
    />,
  )
  expect(screen.getByText(/Until Oct 9, 2026/)).toHaveTextContent("In use")
  expect(screen.queryByRole("button", { name: "Edit Had a cold" })).not.toBeInTheDocument()

  fireEvent.click(screen.getByRole("button", { name: "Edit Sore knee" }))
  const box = screen.getByRole("textbox", { name: "Edit Sore knee" })
  fireEvent.change(box, { target: { value: "Sore left knee" } })
  fireEvent.keyDown(box, { key: "Enter" })
  await waitFor(() => expect(h.save).toHaveBeenCalledWith({ id: "a", text: "Sore left knee" }))

  // Disabled until the save has finished.
  const del = screen.getByRole("button", { name: "Delete Had a cold" })
  await waitFor(() => expect(del).toBeEnabled())
  fireEvent.click(del)
  expect(h.forget).not.toHaveBeenCalled()
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }))
  await waitFor(() => expect(h.forget).toHaveBeenCalledWith(["b"]))
})
