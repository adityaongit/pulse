// The server scores the demo database exactly as Pulse Mobile does: __parity__/mobile-scores.json is what the app's own
// pipeline wrote for the same 180 days (issue #80). Recorded from pulse-mobile 1.1.0 with one fix the app does not have
// yet: a night with no skin-temperature baseline has no deviation, instead of its absolute temperature read as one.
// When the engines move together, run the app's pipeline on the demo seed and record the file again.
import { expect, it } from "vitest";
import { rows, sql } from "../db";
import { seeded, USER } from "../testing";
import snapshot from "./__parity__/mobile-scores.json";

type Day = Record<"recovery" | "strain" | "sleep" | "needMin" | "stress" | "energy" | "targetLow" | "targetHigh" | "pulseAge", number | null> & { day: string };

it("scores every seeded day as Pulse Mobile does", async () => {
  const actual = await rows<Day>(
    await seeded(),
    sql`select day, (recovery->>'value')::float8 recovery, (strain->'engine'->'strain'->>'value')::float8 strain,
          (sleep->>'performance')::float8 sleep, (sleep->>'needMin')::float8 "needMin", (stress->>'average')::float8 stress,
          (energy_bank->>'value')::float8 energy, (strain_target->>'low')::float8 "targetLow",
          (strain_target->>'high')::float8 "targetHigh", (healthspan->>'pulseAge')::float8 "pulseAge"
        from daily_scores where user_id = ${USER} order by day`,
  );
  const expected = snapshot as Day[];
  expect(actual.map((d) => d.day)).toEqual(expected.map((d) => d.day));
  expected.forEach(({ day, ...scores }, i) => {
    for (const [k, e] of Object.entries(scores) as [Exclude<keyof Day, "day">, number | null][]) {
      const a = actual[i][k];
      if (e == null) expect(a, `${day} ${k}`).toBeNull();
      else expect(a, `${day} ${k}`).toBeCloseTo(e, 6);
    }
  });
});
