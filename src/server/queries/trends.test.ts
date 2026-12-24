import { expect, it } from "vitest";
import { recordsOf } from "./trends";

it("takes the highest and lowest settled day, the first on a tie, without provisional days", () => {
  const p = (day: string, value: number | null, provisional?: boolean) => ({ day, value, ...(provisional && { provisional }) });
  expect(recordsOf([p("2026-01-01", 40), p("2026-01-02", 70), p("2026-01-03", 70), p("2026-01-04", 30), p("2026-01-05", 90, true), p("2026-01-06", null)])).toEqual({
    high: { value: 70, day: "2026-01-02" },
    low: { value: 30, day: "2026-01-04" },
  });
  expect(recordsOf([p("2026-01-01", null)])).toEqual({ high: null, low: null });
});
