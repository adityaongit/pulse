import { describe, expect, it } from "vitest";
import { sameExercise, uniqueExercises } from "./exercises";

const walk = { id: "a", day: "2026-10-01", type: "WALKING", startTs: 1000, endTs: 2800, distanceM: 1900, source: "google" };
const copy = { ...walk, id: "b", startTs: 1002, endTs: 2805, distanceM: 1901 };

describe("duplicate exercises", () => {
  it("keeps a stable original despite source ordering and small timing/distance differences", () => {
    expect(uniqueExercises([copy, walk])).toEqual([walk]);
    expect(uniqueExercises([walk, copy])).toEqual([walk]);
  });

  it.each([
    { ...copy, type: "RUNNING" },
    { ...copy, day: "2026-10-02" },
    { ...copy, startTs: 1040 },
    { ...copy, endTs: 2840 },
    { ...copy, distanceM: 2100 },
    { ...copy, endTs: 1200 },
    { ...copy, startTs: 2800, endTs: 4600 },
  ])("preserves distinct or uncertain records: %j", (other) => {
    expect(uniqueExercises([walk, other])).toHaveLength(2);
  });

  it.each([null, 0])("merges copies that agree on both ends when one has no distance (%j)", (distanceM) => {
    expect(uniqueExercises([walk, { ...copy, distanceM }])).toEqual([walk]);
  });

  it("merges a strength workout synced twice, which has no distance (issue #78)", () => {
    const lift = { ...walk, type: "STRENGTH_TRAINING", distanceM: null };
    expect(uniqueExercises([{ ...lift, id: "b" }, lift])).toEqual([lift]);
  });

  it("keeps short activities even when their endpoints and distances agree", () => {
    expect(uniqueExercises([{ ...walk, endTs: 1200 }, { ...copy, endTs: 1202 }])).toHaveLength(2);
  });

  it("does not merge a chain whose endpoints exceed the tolerance", () => {
    const middle = { ...copy, startTs: 1025, endTs: 2825 };
    const last = { ...copy, id: "c", startTs: 1050, endTs: 2850 };
    expect(uniqueExercises([last, middle, walk])).toEqual([walk, last]);
    expect(sameExercise(walk, walk)).toBe(true);
  });

  describe("one workout from two platforms", () => {
    const band = { id: "a", day: "2026-10-01", type: "STRENGTH_TRAINING", startTs: 1000, endTs: 4000, distanceM: null, source: "FITBIT", name: null };
    const app = { ...band, id: "b", startTs: 880, endTs: 4300, source: "HEALTH_CONNECT", name: "Push day" };

    it("is one when they share most of the shorter copy: the longest stays, in any order", () => {
      expect(uniqueExercises([band, app])).toEqual([app]);
      expect(uniqueExercises([app, band])).toEqual([app]);
    });

    it("keeps the named copy when both last as long", () => {
      const named = { ...app, startTs: 1010, endTs: 4010 };
      expect(uniqueExercises([band, named])).toEqual([named]);
    });

    it.each(["WEIGHTLIFTING", "OTHER_WORKOUT", "UNSPECIFIED"])("matches %s", (type) => {
      expect(uniqueExercises([{ ...band, type }, app])).toEqual([app]);
    });

    it.each([
      { ...app, type: "RUNNING" },
      { ...app, type: "TENNIS" },
      { ...app, day: "2026-10-02" },
      { ...app, startTs: 2500, endTs: 5500 }, // half shared
      { ...app, startTs: 1000, endTs: 1600 }, // a drill inside it
      { ...app, startTs: 4000, endTs: 7000 }, // back to back
    ])("is two otherwise: %j", (other) => {
      expect(uniqueExercises([band, other])).toHaveLength(2);
    });
  });

  describe("a workout made in Pulse and a synced one", () => {
    // The id sorts before the synced one's, so only the source decides which stays.
    const own = { id: "Pulse", day: "2026-10-01", type: "WALKING", startTs: 1300, endTs: 3000, distanceM: null, source: "pulse" };

    it("are one workout when they overlap for most of their length: the synced one stays", () => {
      expect(uniqueExercises([own, walk])).toEqual([walk]);
      expect(uniqueExercises([walk, { ...own, type: "HIKING" }])).toEqual([walk]);
      expect(sameExercise(own, walk)).toBe(true);
    });

    it.each([
      { ...own, startTs: 2000, endTs: 3800 }, // 800 s of 1800 shared
      { ...own, startTs: 1000, endTs: 9000 }, // the synced one is a small part of it
      { ...own, type: "RUNNING" },
      { ...own, day: "2026-10-02" },
    ])("are two otherwise: %j", (other) => {
      expect(uniqueExercises([walk, other])).toHaveLength(2);
    });

    it("sports without a kind of their own must be the same type", () => {
      expect(uniqueExercises([{ ...walk, type: "TENNIS" }, { ...own, type: "SWIMMING" }])).toHaveLength(2);
      expect(uniqueExercises([{ ...walk, type: "TENNIS" }, { ...own, type: "TENNIS" }])).toHaveLength(1);
    });

    it("two made in Pulse are never merged by overlap alone", () => {
      expect(uniqueExercises([own, { ...own, id: "Pulse2" }])).toHaveLength(2);
    });
  });
});
