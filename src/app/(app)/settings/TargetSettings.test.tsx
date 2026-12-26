import { act, fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { PLAN_DEFAULTS } from "@/core/algorithms/weeklyPlan"
import { DEFAULT_GOALS } from "@/lib/goals"
import { NO_CUSTOM } from "@/lib/nutrition"
import { TargetSettings } from "./TargetSettings"

const { saveGoals, savePlan, saveNutritionTargets } = vi.hoisted(() => ({ saveGoals: vi.fn(), savePlan: vi.fn(), saveNutritionTargets: vi.fn() }))
vi.mock("@/server/actions/goals", () => ({ saveGoals, savePlan, saveNutritionTargets }))

const setup = () => render(<TargetSettings goals={DEFAULT_GOALS} plan={PLAN_DEFAULTS} custom={NO_CUSTOM} basis={{ weightKg: 70, heightCm: null, burned: [] }} />)
const box = (name: RegExp) => screen.getByRole<HTMLInputElement>("textbox", { name })
const type = (name: RegExp, value: string) =>
  act(async () => {
    fireEvent.change(box(name), { target: { value } })
    fireEvent.blur(box(name))
  })

beforeEach(() => {
  for (const f of [saveGoals, savePlan, saveNutritionTargets]) f.mockReset().mockResolvedValue({ ok: true, data: undefined })
})

describe("TargetSettings", () => {
  it("saves a number on leaving its box, turns a cleared goal off and keeps its number", async () => {
    setup()
    await type(/^Steps target/, "12,000")
    expect(saveGoals).toHaveBeenLastCalledWith({ ...DEFAULT_GOALS, targets: { ...DEFAULT_GOALS.targets, steps: 12_000 } })
    expect(box(/^Steps target/).value).toBe("12000")
    await type(/^Steps target/, "")
    expect(saveGoals).toHaveBeenLastCalledWith({ targets: { ...DEFAULT_GOALS.targets, steps: 12_000 }, enabled: { ...DEFAULT_GOALS.enabled, steps: false } })
    expect(box(/^Steps target/).placeholder).toBe("Off")
  })

  it("keeps a rejected number in view with its reason and does not save it", async () => {
    setup()
    await type(/^Strength sessions target/, "9")
    expect(screen.getByRole("alert").textContent).toBe("Between 1 and 7")
    expect(box(/^Strength sessions target/).value).toBe("9")
    expect(savePlan).not.toHaveBeenCalled()
  })

  it("shows Pulse's nutrition suggestions in grey, and moves them with the person's own number", async () => {
    setup()
    expect(box(/^Protein target/)).toMatchObject({ value: "", placeholder: "112" })
    expect(box(/^Fat target/).placeholder).toBe("67") // 30 % of 2,000 kcal
    await type(/^Calories target/, "3000")
    expect(saveNutritionTargets).toHaveBeenCalledWith({ ...NO_CUSTOM, kcal: 3000 })
    expect(box(/^Fat target/).placeholder).toBe("100")
  })

  it("asks for the shortest session once runs count", async () => {
    setup()
    expect(screen.queryByRole("textbox", { name: /^Shortest session/ })).toBeNull()
    await type(/^Runs target/, "3")
    expect(savePlan).toHaveBeenLastCalledWith({ ...PLAN_DEFAULTS, targets: { ...PLAN_DEFAULTS.targets, runs: 3 }, enabled: { ...PLAN_DEFAULTS.enabled, runs: true } })
    expect(box(/^Shortest session/).value).toBe("20")
  })

  it("goes back to what is stored when the server refuses", async () => {
    saveGoals.mockResolvedValue({ ok: false, error: "Signed out. Sign in again." })
    setup()
    await type(/^Floors target/, "20")
    expect(box(/^Floors target/).value).toBe("10")
  })
})
