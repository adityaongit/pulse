import { fireEvent, render, screen } from "@testing-library/react"
import { expect, it, vi } from "vitest"
import { useDaySwipe } from "./useDaySwipe"

function Page({ onSwipe }: { onSwipe: (dir: 1 | -1) => void }) {
  useDaySwipe(onSwipe)
  return null
}
const setup = () => {
  const onSwipe = vi.fn()
  render(
    <main id="main">
      <p>Page</p>
      <div className="recharts-wrapper">Chart</div>
      <div style={{ touchAction: "pan-y" }}>Orb</div>
      <Page onSwipe={onSwipe} />
    </main>
  )
  return onSwipe
}
const swipe = (text: string, dx: number, dy = 0) => {
  const el = screen.getByText(text)
  const at = (x: number, y: number) => ({ clientX: x, clientY: y, identifier: 0, target: el })
  fireEvent.touchStart(el, { touches: [at(200, 300)] })
  for (const k of [0.25, 0.5, 1]) fireEvent.touchMove(el, { touches: [at(200 + dx * k, 300 + dy * k)] })
  fireEvent.touchEnd(el, { touches: [], changedTouches: [at(200 + dx, 300 + dy)] })
}

it("goes to the next day on a swipe left and the day before on a swipe right", () => {
  const onSwipe = setup()
  swipe("Page", -120)
  swipe("Page", 120)
  expect(onSwipe.mock.calls).toEqual([[1], [-1]])
})

it("leaves scrolls, short drags, charts and anything that pans sideways alone", () => {
  const onSwipe = setup()
  swipe("Page", -120, 200)
  swipe("Page", -20)
  swipe("Chart", -120)
  swipe("Orb", -120)
  expect(onSwipe).not.toHaveBeenCalled()
})
