import { describe, expect, it } from "vitest";
import { bestCooperRun, cooperLookbackStart, cooperVo2max } from "./cooper";

const formula = (distance12: number) => (distance12 - 504.9) / 44.73;

describe("cooperVo2max (Cooper 1968)", () => {
  it("uses the 12-minute run equation at exactly 12 minutes", () => {
    expect(cooperVo2max(2400, 12)).toBeCloseTo(formula(2400), 10);
    expect(cooperVo2max(1500, 12)).toBeCloseTo(formula(1500), 10);
  });

  it("projects a longer run's average pace to 12 minutes", () => {
    expect(cooperVo2max(5000, 30)).toBeCloseTo(formula(2000), 10);
    expect(cooperVo2max(10_000, 60)).toBeCloseTo(formula(2000), 10);
  });

  it("rejects missing, short, and unscorable runs", () => {
    expect(cooperVo2max(null, 30)).toBeNull();
    expect(cooperVo2max(0, 30)).toBeNull();
    expect(cooperVo2max(Number.NaN, 30)).toBeNull();
    expect(cooperVo2max(3000, 9.99)).toBeNull();
    expect(cooperVo2max(400, 12)).toBeNull(); // below Cooper's 504.9 m intercept
  });
});

describe("bestCooperRun", () => {
  const runs = [
    { day: "2026-01-01", distanceM: 5000, minutes: 30 }, // 2000 m / 12 min
    { day: "2026-01-10", distanceM: 3000, minutes: 15 }, // 2400 m / 12 min, fastest
    { day: "2026-01-20", distanceM: 2000, minutes: 5 }, // too short to project
    { day: "2026-02-01", distanceM: 3000, minutes: 15 }, // same pace, newer
  ];

  it("picks the fastest qualifying run, with the newer run on a tie", () => {
    expect(bestCooperRun(runs, "2026-01-01", "2026-02-28")).toMatchObject({
      day: "2026-02-01",
      distanceM: 3000,
      minutes: 15,
    });
    expect(bestCooperRun(runs, "2026-01-01", "2026-02-28")!.vo2max).toBeCloseTo(formula(2400), 10);
  });

  it("keeps the window inclusive and ignores runs outside it", () => {
    expect(bestCooperRun(runs, "2026-01-02", "2026-01-19")).toMatchObject({ day: "2026-01-10" });
    expect(bestCooperRun(runs, "2026-01-02", "2026-01-09")).toBeNull();
  });
});

describe("cooperLookbackStart", () => {
  it("is 89 days before the last day, inclusive", () => {
    expect(cooperLookbackStart("2026-12-14")).toBe("2026-09-16");
    expect(cooperLookbackStart("2026-03-01")).toBe("2025-12-02");
  });
});
