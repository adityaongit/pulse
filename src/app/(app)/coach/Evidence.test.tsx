import { render, screen } from "@testing-library/react"
import { expect, it } from "vitest"
import { Evidence } from "./Evidence"

it("shows coverage, dates and a source link for a sparse trend", () => {
  render(<Evidence name="get_trend" output={{ metric: "Recovery", key: "recovery", unit: "%", start: "2026-09-30", end: "2026-10-02", observedDays: 1, calendarDays: 3, average: { value: 80, reason: null, provisional: true }, previous: { average: { value: null } }, points: [{ value: null }, { value: 80 }, { value: null }] }} />)
  expect(screen.getByText("1 of 3 days measured")).toBeVisible()
  expect(screen.getByRole("link")).toHaveAttribute("href", "/trends?metric=recovery")
  expect(screen.getByText("Provisional")).toBeVisible()
});

it("keeps weak habit evidence visible without claiming causation", () => {
  render(<Evidence name="get_journal_impacts" output={{ outcome: "recovery", unit: "%", effects: [{ behaviour: "Late meal", delta: -2, yesDays: 6, noDays: 7, confidenceInterval: [-5, 1], effect: "none" }] }} />)
  expect(screen.getByText("6 days with, 7 without")).toBeVisible()
  expect(screen.getByText(/90% interval: -5.0 to 1.0.*No clear association/)).toBeVisible()
  expect(screen.getByText(/not proof of cause/)).toBeVisible()
});

it("an unavailable sleep metric stays missing and never displays a fabricated bedtime", () => {
  const missing = { value: null, reason: "awaiting_sleep_sync", provisional: false }
  render(<Evidence name="get_sleep" output={{ day: "2026-10-02", timeZone: "Asia/Kolkata", asleepMinutes: missing, summary: [], details: [], planner: missing }} />)
  expect(screen.getAllByText(/Waiting for/).length).toBeGreaterThan(0)
  expect(screen.queryByText(/planned bedtimes/)).not.toBeInTheDocument()
  expect(screen.getByRole("link")).toHaveAttribute("href", "/sleep?d=2026-10-02")
});

it("old saved trend results still have a usable evidence link", () => {
  render(<Evidence name="get_trend" output={{ metric: "Recovery", periods: [] }} />)
  expect(screen.getByRole("link")).toHaveAttribute("href", "/trends")
});

it("shows the day's food only when some was logged, and survives a chat saved before food was read", () => {
  const n = (value: number | null) => ({ value, unit: "g", reason: value === null ? "no_data" : null, provisional: false })
  const { rerender } = render(<Evidence name="get_day" output={{ day: "2026-10-02", nutrition: { kcal: { ...n(1840), unit: "kcal" }, protein: n(92), carbs: n(null), fat: n(null) } }} />)
  expect(screen.getByText("Nutrition · Oct 2")).toBeVisible()
  expect(screen.getByText("1,840")).toBeVisible()
  expect(screen.getByRole("link", { name: "Open Nutrition · Oct 2" })).toHaveAttribute("href", "/metric/calories_in")
  rerender(<Evidence name="get_day" output={{ day: "2026-10-02" }} />)
  expect(screen.queryByText("Protein")).not.toBeInTheDocument()
  expect(screen.getByRole("link")).toHaveAttribute("href", "/recovery?d=2026-10-02")
})

it("reads a log in plain words, dates included", () => {
  render(<Evidence name="get_log" output={{ start: "2026-09-26", end: "2026-10-02", periods: [{ start: "2026-09-29", end: "2026-10-02" }], days: [{ day: "2026-10-01", food: [], moods: [{ at: "21:00", moods: ["CALM"], valence: "PLEASANT" }], symptoms: [], ovulationTests: [{ at: "07:00", result: "NEGATIVE" }] }] }} />)
  expect(screen.getByText("Period · Sep 29 to Oct 2")).toBeVisible()
  expect(screen.getByText("Oct 1 21:00 · Pleasant, Calm")).toBeVisible()
  expect(screen.getByText("Oct 1 07:00 · Ovulation test · Negative")).toBeVisible()
})
