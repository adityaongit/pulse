import { gunzipSync } from "node:zlib"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { expect, it, vi } from "vitest"
import { BackupCard } from "./BackupCard"

const h = vi.hoisted(() => ({ restore: vi.fn<(form: FormData) => Promise<unknown>>(async () => ({ ok: true, data: { skipped: 2, recorded: 0 } })), success: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock("sonner", () => ({ toast: { success: h.success, error: vi.fn() } }))
vi.mock("@/server/actions/backup", () => ({ restoreBackupAction: h.restore }))

it("asks before it sends the picked file, gzipped, and says what was left out", async () => {
  render(<BackupCard />)
  expect(screen.getByRole("link", { name: "Back up" })).toHaveAttribute("href", "/export/backup")
  const pick = () => fireEvent.change(screen.getByLabelText("Backup file"), { target: { files: [new File(['{"app":"pulse"}'], "pulse-backup.json")] } })

  pick()
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }))
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
  expect(h.restore).not.toHaveBeenCalled()

  pick()
  const dialog = await screen.findByRole("dialog")
  expect(dialog).toHaveTextContent("pulse-backup.json")
  fireEvent.click(within(dialog).getByRole("button", { name: "Restore" }))
  await waitFor(() => expect(h.success).toHaveBeenCalledWith("Backup restored", expect.objectContaining({ description: expect.stringContaining("2 items couldn’t be used and were left out.") })))
  const sent = h.restore.mock.calls[0][0].get("file") as File
  expect(gunzipSync(Buffer.from(await sent.arrayBuffer())).toString()).toBe('{"app":"pulse"}')
})
