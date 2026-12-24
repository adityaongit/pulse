// The nutrition targets: protein at 1.6 g per kg of the latest weight (a healthy weight for the height, else 100 g,
// without one), calories at the average burn (2,000 without it), fat and carbs from those, and the person's own numbers.
import { describe, expect, it } from "vitest";
import { calorieTarget, DEFAULT_KCAL, DEFAULT_PROTEIN_G, NO_CUSTOM, parseCustomTargets, parseMacro, proteinTarget, resolveTargets, zoneOf } from "./nutrition";

describe("suggestions", () => {
  it("protein is 1.6 g per kg of the latest weight, else of a healthy weight for the height, else 100 g", () => {
    expect(proteinTarget(72.4, 178)).toEqual({ value: 116, custom: false, basis: "1.6 g per kg at 72.4 kg" });
    const h = proteinTarget(null, 165);
    expect(h.value).toBe(Math.round(22 * 1.65 ** 2 * 1.6)); // 59.9 kg → 96 g
    expect(h.basis).toContain("165 cm (60 kg)");
    expect(proteinTarget(null, null).value).toBe(DEFAULT_PROTEIN_G);
    expect(proteinTarget(4, null).value).toBe(DEFAULT_PROTEIN_G); // an implausible reading is no weight
  });

  it("calories are the average burn of the last 14 days, to the nearest 50, once three days have one", () => {
    expect(calorieTarget([2310, 2420, null, 2390])).toMatchObject({ value: 2350, custom: false });
    // Only the last 14 days count; nearly empty days (band off) are left out.
    expect(calorieTarget([...Array(10).fill(4000), ...Array(14).fill(2000), 300]).value).toBe(2000);
    expect(calorieTarget([2500, 2600]).value).toBe(DEFAULT_KCAL);
  });

  it("fat is 30 % of the calories and carbs what is left, following the person's own numbers", () => {
    const t = resolveTargets(NO_CUSTOM, { weightKg: 70, heightCm: 175, burned: Array(14).fill(2200) });
    expect([t.kcal.value, t.protein.value, t.fat.value, t.carbs.value]).toEqual([2200, 112, 73, Math.round((2200 - 112 * 4 - 73 * 9) / 4)]);
    const own = resolveTargets({ kcal: 1800, protein: 150, carbs: null, fat: 50 }, { weightKg: 70, heightCm: null, burned: [] });
    expect(own.kcal).toEqual({ value: 1800, custom: true, basis: "Your target" });
    expect(own.carbs).toMatchObject({ value: Math.round((1800 - 600 - 450) / 4), custom: false });
    // Never a negative carb target.
    expect(resolveTargets({ kcal: 1000, protein: 300, carbs: null, fat: null }, { weightKg: null, heightCm: null, burned: [] }).carbs.value).toBe(0);
  });
});

describe("the person's own targets", () => {
  it("a blank field is Pulse's suggestion, else a whole number in range", () => {
    expect(parseMacro("protein", " ")).toEqual({ value: null, error: null });
    expect(parseMacro("kcal", "2,300")).toEqual({ value: 2300, error: null });
    expect(parseMacro("protein", "120.5")).toEqual({ value: null, error: "Whole numbers only" });
    expect(parseMacro("protein", "lots")).toEqual({ value: null, error: "Enter a number" });
    expect(parseMacro("kcal", "300")).toEqual({ value: null, error: "Between 800 and 8,000 kcal" });
  });

  it("reads what was stored tolerantly", () => {
    expect(parseCustomTargets(null)).toEqual(NO_CUSTOM);
    expect(parseCustomTargets({ protein: 140, kcal: 50, fat: "60", carbs: 210 })).toEqual({ kcal: null, protein: 140, carbs: 210, fat: null });
  });
});

it("a day is Under below 90 % of the goal, In zone from 90 to 110 %, Over above", () => {
  expect([1799, 1800, 2200, 2201].map((v) => zoneOf(v, 2000))).toEqual(["under", "in", "in", "over"]);
});
