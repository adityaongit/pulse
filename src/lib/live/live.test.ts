import { describe, expect, it } from "vitest";
import { dayStrain, weight, workoutStrain, zonesOf } from "@/core/engine/strain";
import { activityView, kcalPerMin, strainWord, withoutSpikes, zonePosition } from "./activityView";
import { alertBand, nextAlert, NO_ALERT } from "./hrAlert";
import { LiveStrain } from "./liveStrain";
import { addReading, elapsedMs, newRecording, parseRecording, pause, resume, type LiveSetup, type Sample } from "./recording";
import { parseHeartRate } from "./strap";

const MAX = 190; // zones from 95 / 114 / 133 / 152 / 171
const w = (bpm: number) => weight(bpm, zonesOf(MAX));
const body = { age: 30, weightKg: 80, sex: "male" as const };
const setup: LiveSetup = { maxHr: MAX, zones: null, base: null, target: null, body };
/** Feeds `bpm` once a second for `seconds`, from `t0` (ms); returns the next free time. */
function feed(s: LiveStrain, bpm: number, t0: number, seconds: number) {
  for (let i = 0; i < seconds; i++) s.add(t0 + i * 1000, bpm);
  return t0 + seconds * 1000;
}

describe("LiveStrain", () => {
  it("adds each reading's zone weight times its seconds", () => {
    const s = new LiveStrain(setup);
    let t = feed(s, 130, 0, 300);
    t = feed(s, 155, t, 600);
    feed(s, 180, t, 300);
    expect(s.units).toBeCloseTo(300 * w(130) + 600 * w(155) + 299 * w(180), 6);
    expect(s.sessionStrain).toBeCloseTo(workoutStrain(s.units), 9);
    expect(s.zoneSeconds.map(Math.round)).toEqual([0, 0, 300, 0, 600, 299]);
    expect([s.avgHr, s.maxBpm]).toEqual([155, 180]);
  });

  it("carries on from the day's stored units and steps", () => {
    const s = new LiveStrain({ ...setup, base: { units: 15000, steps: 8000 } });
    expect(s.dayStrain).toBeCloseTo(dayStrain(8000, 15000), 9);
    feed(s, 160, 0, 1201);
    expect(s.dayStrain).toBeCloseTo(dayStrain(8000, 15000 + 1200 * w(160)), 6);
  });

  it("credits at most 2 minutes across a gap, and rejects impossible readings and jumps", () => {
    const s = new LiveStrain(setup);
    expect(s.add(0, 20)).toBe(false);
    expect(s.add(0, 100)).toBe(true);
    expect(s.add(1000, 160)).toBe(false); // +60 in a second
    expect(s.add(600_000, 170)).toBe(true);
    expect(s.units).toBeCloseTo(w(100) * 120, 6);
  });
});

describe("activityView", () => {
  it("counts heart rate, calories and Strain over a run", () => {
    const v = activityView(Array.from({ length: 61 }, (_, i): Sample => [i * 5000, 150, 0]), setup);
    expect(v).toMatchObject({ avgHr: 150, maxHr: 150, kcal: Math.round(kcalPerMin(150, body) * 5) });
    expect(v.activityStrain).toBeGreaterThan(0);
    expect(v.zoneSeconds.reduce((a, b) => a + b, 0)).toBe(300);
  });

  it("credits nothing across a pause or a long gap, and no calories without the body figures", () => {
    const total = (xs: Sample[]) => activityView(xs, setup).zoneSeconds.reduce((a, b) => a + b, 0);
    expect(total([[0, 150, 0], [5000, 150, 0], [10_000, 150, 1], [15_000, 150, 1]])).toBe(10);
    expect(total([[0, 150, 0], [60_000, 150, 0]])).toBe(0);
    expect(activityView([[0, 150, 0], [5000, 150, 0]], { ...setup, body: null }).kcal).toBeNull();
  });

  it("drops a lone spike, and keeps real changes", () => {
    const bpm = (...xs: number[]) => withoutSpikes(xs.map((b, i): Sample => [i * 1000, b, 0])).map((s) => s[1]);
    expect(bpm(80, 160, 82)).toEqual([80, 82]);
    expect(bpm(160, 80, 81)).toEqual([80, 81]);
    expect(bpm(80, 100, 120)).toEqual([80, 100, 120]);
  });

  it("places the bpm inside its zone and names the Strain", () => {
    expect(zonePosition(76, MAX)).toEqual({ zone: 0, at: 0 });
    expect(zonePosition(123.5, MAX)).toEqual({ zone: 2, at: 0.5 });
    expect(zonePosition(200, MAX)).toEqual({ zone: 5, at: 1 });
    expect([30, 50, 70].map((d) => strainWord(10, d, [40, 60]))).toEqual(["Restorative", "Optimal", "Overreaching"]);
    expect([40, 55, 70, 85].map((s) => strainWord(s, 90, null))).toEqual(["Light", "Moderate", "Strenuous", "All out"]);
  });
});

describe("the heart-rate alert", () => {
  it("runs from the zone's lower bound to just under the next zone, Zone 5 to max HR", () => {
    expect(alertBand(2, MAX)).toEqual({ low: 114, high: 132 });
    expect(alertBand(5, MAX)).toEqual({ low: 171, high: 190 });
    expect(alertBand(1, MAX, [100, 120, 140, 160, 175])).toEqual({ low: 100, high: 119 });
  });

  it("fires after 10 seconds outside, at most once a minute, and clears back in the zone", () => {
    const band = { low: 114, high: 132 };
    const fired: number[] = [];
    let s = NO_ALERT;
    const at = (sec: number, bpm: number) => {
      const r = nextAlert(s, bpm, band, sec * 1000);
      s = r.state;
      if (r.fire) fired.push(sec);
    };
    for (let i = 0; i <= 80; i++) at(i, 140);
    expect(fired).toEqual([10, 70]);
    expect(s.cue).toBe("above");
    at(81, 120);
    expect(s.cue).toBeNull();
    for (let i = 82; i < 91; i++) at(i, 100); // 8 seconds outside: nothing yet
    expect(s.cue).toBeNull();
  });
});

describe("a recording", () => {
  const start = () => newRecording({ type: "running", showTarget: true, alertZone: null }, 1_000);

  it("leaves pauses out of the time, and starts a new run of readings after one", () => {
    let r = addReading(start(), 120, 3_000);
    r = pause(r, 11_000);
    expect(elapsedMs(r, 99_000)).toBe(10_000);
    expect(addReading(r, 130, 20_000)).toBe(r); // paused: not recorded
    r = addReading(resume(r, 61_000), 130, 63_000);
    expect(elapsedMs(r, 66_000)).toBe(15_000);
    expect(r.samples).toEqual([[2_000, 120, 0], [12_000, 130, 1]]);
  });

  it("ends when it last stopped, however late it is finished, until it is resumed", () => {
    const stopped = pause(start(), 200_000);
    expect(pause(stopped, 900_000).endedAt).toBe(200_000);
    expect(resume(stopped, 900_000).endedAt).toBeNull();
  });

  it("comes back from storage; a damaged one reads as none", () => {
    const r = addReading(start(), 120, 3_000);
    expect(parseRecording(JSON.stringify(r))).toEqual(r);
    for (const bad of [null, "", "{", "[]", '{"type":"running"}']) expect(parseRecording(bad)).toBeNull();
  });
});

it("reads the Heart Rate Measurement: 8 and 16 bit, no contact, no reading", () => {
  const parse = (...bytes: number[]) => parseHeartRate(new DataView(Uint8Array.from(bytes).buffer));
  expect(parse(0x00, 72)).toBe(72);
  expect(parse(0x06, 72)).toBe(72); // contact
  expect(parse(0x01, 0x2c, 0x01)).toBe(300);
  expect(parse(0x04, 72)).toBeNull(); // contact supported, none
  expect(parse(0x00, 0)).toBeNull();
  expect(parse(0x01, 72)).toBeNull();
});
