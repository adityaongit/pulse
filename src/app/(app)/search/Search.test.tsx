import { fireEvent, render, screen, within } from "@testing-library/react"
import { beforeEach, expect, it, vi } from "vitest"
import { ShellStatusProvider } from "@/components/shells/ShellStatus"
import { CATALOGUE, SUGGESTED } from "./catalogue"
import { Search } from "./Search"

const push = vi.fn()
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), usePathname: () => "/search", useSearchParams: () => new URLSearchParams("d=2026-10-01") }))
vi.mock("next/link", () => ({ default: ({ onClick, ...p }: React.ComponentProps<"a">) => <a {...p} onClick={(e) => { e.preventDefault(); onClick?.(e) }} /> }))

const setup = () =>
  render(
    <ShellStatusProvider value={{ mode: "demo", sync: { state: "ok", lastSuccessAt: null }, connection: "connected", today: "2026-10-05" }}>
      <Search entries={CATALOGUE} suggested={SUGGESTED} />
    </ShellStatusProvider>
  )
beforeEach(() => {
  localStorage.clear()
  push.mockClear()
})

it("opens the top match on Enter with the selected day, and keeps only its id", () => {
  setup()
  const field = screen.getByRole("searchbox", { name: "Search Pulse" })
  expect(screen.getByRole("region", { name: "Suggested" })).toBeInTheDocument()
  fireEvent.change(field, { target: { value: "resting hr" } })
  expect(screen.queryByRole("region", { name: "Suggested" })).not.toBeInTheDocument()
  fireEvent.submit(field.closest("form")!)
  expect(push).toHaveBeenCalledWith("/metric/rhr?d=2026-10-01")
  expect(localStorage.getItem("pulse.search.recent")).toBe('["rhr"]')
})

it("lists what was opened under Recent, and says when nothing matches", () => {
  const first = setup()
  fireEvent.click(within(screen.getByRole("region", { name: "Suggested" })).getByRole("link", { name: "Recovery" }))
  first.unmount()
  setup()
  expect(within(screen.getByRole("region", { name: "Recent" })).getByRole("link", { name: "Recovery" })).toHaveAttribute("href", "/recovery?d=2026-10-01")
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzqx" } })
  expect(screen.getByText("Nothing matches “zzqx”")).toBeInTheDocument()
})
