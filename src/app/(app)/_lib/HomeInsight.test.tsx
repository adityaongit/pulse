import { fireEvent, render, screen } from "@testing-library/react"
import { expect, it } from "vitest"
import { HomeInsight } from "./HomeInsight"

const items = [
  { key: "a", title: "First", body: "One", href: "/sleep" },
  { key: "b", title: "Second", body: "Two", href: "/recovery" },
]

it("the tick dismisses the top card, and the day's cookie keeps it away", () => {
  const { unmount } = render(<HomeInsight items={items} cookie="pulse-insights-test" />)
  expect(screen.getByRole("link").getAttribute("href")).toBe("/sleep")
  fireEvent.click(screen.getByRole("button", { name: "Dismiss this insight (2 left)" }))
  expect(screen.getByRole("link").getAttribute("href")).toBe("/recovery")
  unmount()

  const again = render(<HomeInsight items={items} cookie="pulse-insights-test" />)
  expect(screen.getByRole("link").getAttribute("href")).toBe("/recovery")
  fireEvent.click(screen.getByRole("button"))
  expect(again.container.firstChild).toBeNull()
})
