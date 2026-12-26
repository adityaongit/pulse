import { describe, expect, it } from "vitest";
import { DEFAULT_GOALS, isDefaultGoals, limitError, parseGoals, parseNumber, TARGET_LIMITS as L } from "./goals";

describe("goal targets", () => {
  it("keeps a typed number inside its limits", () => {
    expect(limitError(L.steps, 10_000)).toBeNull();
    expect(limitError(L.steps, 500)).toBe("Between 1,000 and 50,000");
    expect(parseNumber(L.steps, "10,000")).toEqual({ value: 10_000, error: null });
    expect(parseNumber(L.steps, "10000.5")).toEqual({ value: null, error: "Whole numbers only" });
    expect(parseNumber(L.distance, "8,5")).toEqual({ value: 8.5, error: null });
    for (const t of ["abc", "", "-5", "1e4"]) expect(parseNumber(L.floors, t), t).toEqual({ value: null, error: "Enter a number" });
  });

  it("reads stored goals tolerantly and falls back to the defaults", () => {
    for (const v of [null, undefined, "x", 3, [], { targets: null, enabled: null }]) expect(parseGoals(v)).toEqual(DEFAULT_GOALS);
    const g = parseGoals({ targets: { steps: 12_000, water: 99 }, enabled: { water: false, bogus: true } });
    expect(g.targets).toEqual({ ...DEFAULT_GOALS.targets, steps: 12_000 });
    expect(g.enabled).toEqual({ ...DEFAULT_GOALS.enabled, water: false });
    // Whatever order the keys came back in (jsonb sorts them), the defaults are the defaults.
    expect(isDefaultGoals(parseGoals({ enabled: DEFAULT_GOALS.enabled, targets: { water: 2000, steps: 10_000 } }))).toBe(true);
  });
});
