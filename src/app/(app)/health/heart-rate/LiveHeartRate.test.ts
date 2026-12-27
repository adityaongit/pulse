import { expect, it } from "vitest"
import { zoneOf } from "./LiveHeartRate"

it("zoneOf reads the zone from the day's bounds, and says nothing without them", () => {
  const bands = [100, 120, 140, 160, 180].map((min, i) => ({ zone: i + 1, min, max: min + 20 })) as Parameters<typeof zoneOf>[0]
  expect(zoneOf(bands, 99)).toBe(0)
  expect(zoneOf(bands, 140)).toBe(3)
  expect(zoneOf(bands, 210)).toBe(5)
  expect(zoneOf(bands, null)).toBeNull()
  expect(zoneOf([], 140)).toBeNull()
})
