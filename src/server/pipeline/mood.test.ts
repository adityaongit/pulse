import { expect, it } from "vitest";
import { MOOD_TAG, moodEntries } from "./mood";

const mood = (day: string, ts: number, valence: string | null) => ({ day, ts, data: { moods: ["CALM"], valence } });

it("answers yes for a pleasant last mood, no for any other, nothing without a valence", () => {
  expect(moodEntries([mood("2026-10-01", 2, "PLEASANT"), mood("2026-10-01", 1, "UNPLEASANT"), mood("2026-10-02", 1, "BASELINE"), mood("2026-10-03", 1, null)])).toEqual([
    { day: "2026-10-01", tag: MOOD_TAG, value: 1 },
    { day: "2026-10-02", tag: MOOD_TAG, value: 0 },
  ]);
});
