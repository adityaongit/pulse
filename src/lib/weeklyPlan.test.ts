import { describe, expect, it } from "vitest";
import { NBSP as S } from "./format";
import { planCaption, planErrorText, planTargetText, planValueText } from "./weeklyPlan";

const none = { current: 0, longest: 0 };

describe("Weekly plan text", () => {
  it("value and target in each target's words", () => {
    expect(planValueText({ key: "steps", value: 7500.4 })).toBe("7,500");
    expect(planValueText({ key: "strength", value: null })).toBe("--");
    expect(planTargetText({ key: "zone13", target: 150 })).toBe(`of 150${S}min`);
    expect(planTargetText({ key: "strength", target: 1 })).toBe(`of 1${S}session`);
    expect(planTargetText({ key: "runs", target: 2 })).toBe(`of 2${S}sessions`);
    expect(planTargetText({ key: "steps", target: 8000 })).toBe("of 8,000");
    expect(planTargetText({ key: "consistency", target: 80 })).toBe("of 80%");
    expect(planTargetText({ key: "sleepNeed", target: 5 })).toBe(`of 5${S}nights`);
  });

  it("captions say how a target stands, what is left and the streak", () => {
    const zone = { key: "zone13" as const, target: 150 };
    expect(planCaption({ ...zone, value: 160, status: "done", expected: 64, streak: { current: 3, longest: 3 } })).toBe("Done · 3-week streak");
    expect(planCaption({ ...zone, value: 160, status: "done", expected: 64, streak: { current: 1, longest: 1 } })).toBe("Done this week");
    expect(planCaption({ ...zone, value: 80, status: "on_pace", expected: 42.9, streak: none })).toBe(`On pace · 70${S}min to go`);
    expect(planCaption({ ...zone, value: 80, status: "on_pace", expected: 42.9, streak: { current: 2, longest: 2 } })).toBe(`70${S}min to go · 2-week streak on the line`);
    expect(planCaption({ ...zone, value: 20, status: "behind", expected: 64.3, streak: none })).toBe(`45${S}min behind pace`);
    expect(planCaption({ key: "steps", target: 8000, value: 7500, status: "behind", expected: null, streak: none })).toBe(`500${S}steps a day short`);
    expect(planCaption({ key: "consistency", target: 80, value: 78, status: "behind", expected: null, streak: none })).toBe(`2${S}points short`);
    expect(planCaption({ key: "strength", target: 2, value: 0, status: "behind", expected: 1.4, streak: none })).toBe(`2${S}sessions to go`);
    expect(planCaption({ key: "sleepNeed", target: 5, value: 1, status: "missed", expected: 4.3, streak: { current: 0, longest: 4 } })).toBe("Missed · best run 4 weeks");
    expect(planCaption({ key: "steps", target: 8000, value: null, status: "no_data", expected: null, streak: none })).toBe("No data yet");
  });

  it("an error code reads as a sentence", () => {
    expect(planErrorText({ code: "between", params: { low: "1", high: "7" } })).toBe("Between 1 and 7");
    expect(planErrorText({ code: "wholeOnly" })).toBe("Whole numbers only");
  });
});
