import { expect, it } from "vitest"
import { activityKind } from "@/server/exercises"
import { ACTIVITY_TYPES, storedType } from "./activityTypes"

it("every type is stored in Google's words, under a kind Pulse draws the same way", () => {
  for (const a of ACTIVITY_TYPES) expect(storedType(a.key), a.key).toMatch(/^[A-Z][A-Z0-9_]*$/)
  expect(["running", "cycling", "functional_fitness", "hiit", "other"].map(storedType)).toEqual(["RUNNING", "BIKING", "STRENGTH_TRAINING", "HIGH_INTENSITY_INTERVAL_TRAINING", "WORKOUT"])
  for (const key of ["walking", "running", "cycling", "weightlifting", "hiit"]) expect(activityKind(storedType(key)), key).toBe(ACTIVITY_TYPES.find((a) => a.key === key)!.kind)
})
