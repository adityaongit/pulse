import { expect, it } from "vitest";
import { clockDuration, CUE, phaseAt, planSession, protocolById, PROTOCOL_IDS, PROTOCOLS, secondsLeft, stageLabel } from "./breath";

const stages = (id: string) => protocolById(id)!.stages;
const box = stages("box");

it("has the four paces with their timings, one pulse in, two out, none on a hold", () => {
  expect(PROTOCOLS.map((p) => p.id)).toEqual([...PROTOCOL_IDS]);
  expect(60_000 / stages("resonance").reduce((a, s) => a + s.ms, 0)).toBeCloseTo(5.5, 2);
  expect(stages("478").map((s) => [s.phase, s.ms])).toEqual([["inhale", 4000], ["hold", 7000], ["exhale", 8000]]);
  expect(stages("sigh").map(stageLabel)).toEqual(["Breathe in", "Top up", "Breathe out slowly"]);
  expect([CUE.inhale.length, CUE.hold, CUE.exhale.length]).toEqual([1, null, 3]);
});

it("plans whole breaths, at least one", () => {
  expect(planSession(box, 1)).toEqual({ cycles: 4, durationMs: 64_000 });
  expect(planSession(stages("478"), 1)).toEqual({ cycles: 3, durationMs: 57_000 });
  expect(planSession(stages("sigh"), 5)).toEqual({ cycles: 30, durationMs: 300_000 });
  expect(planSession(box, 0)).toEqual({ cycles: 1, durationMs: 16_000 });
});

it("finds the stage and counts it down", () => {
  expect(phaseAt(box, 0)).toEqual({ stage: 0, start: 0, end: 4000 });
  expect(phaseAt(box, 4000)).toEqual({ stage: 1, start: 4000, end: 8000 });
  expect(phaseAt(box, 15_999)).toEqual({ stage: 3, start: 12_000, end: 16_000 });
  expect(phaseAt(box, 16_000)).toEqual({ stage: 0, start: 16_000, end: 20_000 });
  expect(phaseAt(box, -50).stage).toBe(0);
  expect([0, 3100, 3999].map((t) => secondsLeft(phaseAt(box, t), t))).toEqual([4, 1, 1]);
});

it("writes a duration as a clock", () => {
  expect([0, 65_000, 3_725_000].map(clockDuration)).toEqual(["0:00", "1:05", "1:02:05"]);
});
