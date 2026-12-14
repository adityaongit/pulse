import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../db";
import { dailyMetrics, dailyValues, exercises, healthRecords } from "../db/schema";
import { SEED_DAYS } from "../sources/seed/scenario";
import { copyDb, ctxFor, dayAt, PROFILE, seeded, USER } from "../testing";
import { getFitness, getHealthHub, getHealthspan, getMonitor } from "./health";

let db: Db;
beforeAll(async () => {
  db = await seeded();
});

const today = dayAt(SEED_DAYS - 1);

describe("getMonitor heart rhythm", () => {
  it("lists the seeded ECG readings newest first, with Fitbit's labels, and counts the notification", async () => {
    const { ecg, irn } = (await getMonitor(today, ctxFor(db))).heartRhythm;
    expect(ecg.map((e) => e.label)).toEqual(["Normal sinus rhythm", "Inconclusive: high heart rate", "Normal sinus rhythm"]);
    expect(ecg.map((e) => e.tone)).toEqual(["optimal", "neutral", "optimal"]);
    expect(ecg[0].at).toBeGreaterThan(ecg[1].at);
    expect(ecg[0].avgBpm).toBe(66);
    expect(irn).toMatchObject({ count: 1, latestDay: dayAt(SEED_DAYS - 22) });
  });

  it("shows only what had happened by the selected day", async () => {
    const { ecg, irn } = (await getMonitor(dayAt(SEED_DAYS - 30), ctxFor(db))).heartRhythm;
    expect(ecg).toHaveLength(1);
    expect(irn).toEqual({ count: 0, latestAt: null, latestDay: null });
  });

  it("reads an unknown classification as no result, never as normal", async () => {
    const db2 = await copyDb(db);
    await db2.insert(healthRecords).values({ userId: USER, id: "x", kind: "ecg", ts: 1, day: today, data: { result: "SOMETHING_NEW" } });
    const x = (await getMonitor(today, ctxFor(db2))).heartRhythm.ecg.find((e) => e.id === "x")!;
    expect(x).toMatchObject({ label: "No result", tone: "neutral", avgBpm: null });
  });
});

describe("getMonitor measurements", () => {
  it("shows weight and body fat against the readings of the 30 days before, and hides metrics never recorded", async () => {
    const m = (await getMonitor(today, ctxFor(db))).measurements;
    expect(m.map((x) => x.key)).toEqual(["weight", "body_fat"]);
    const w = async (d: string) =>
      (await db.select({ w: dailyMetrics.weightKg }).from(dailyMetrics).where(and(eq(dailyMetrics.userId, USER), eq(dailyMetrics.day, d))))[0].w;
    // Monthly weigh-ins on day indexes 2, 32, ... 152: the latest is 152, compared with 122.
    expect(m[0].metric.value).toBe(await w(dayAt(152)));
    expect(m[0].average).toBe(await w(dayAt(122)));
    expect(m[0].caption).toMatch(/^\w{3}, \w{3} \d+$/);
  });

  it("adds blood glucose and core temperature once there is a value, and says no data before the first", async () => {
    const db2 = await copyDb(db);
    await db2.insert(dailyValues).values([
      { userId: USER, day: dayAt(170), key: "glucose", value: 98 },
      { userId: USER, day: dayAt(175), key: "glucose", value: 104 },
      { userId: USER, day: dayAt(176), key: "core_temp", value: 36.8 },
    ]);
    const m = (await getMonitor(today, ctxFor(db2))).measurements;
    expect(m.map((x) => x.key)).toEqual(["weight", "body_fat", "glucose", "core_temp"]);
    expect(m[2]).toMatchObject({ metric: { value: 104 }, average: 98, unit: "mg/dL" });
    expect(m[3].average).toBeNull();
    const before = (await getMonitor(dayAt(160), ctxFor(db2))).measurements[2];
    expect(before.metric).toMatchObject({ value: null, reason: "no_data" });
  });
});

describe("getFitness Cooper 1968 estimate", () => {
  it("is opt-in, shared by the Fitness page and hub, and never falls back to Fitbit", async () => {
    const db2 = await copyDb(db);
    await db2.delete(exercises);
    const run = (id: string, day: string, distanceM: number, minutes: number, type = "RUNNING") => ({
      userId: USER,
      id,
      day,
      startTs: 1,
      endTs: 1 + minutes * 60,
      type,
      name: id,
      calories: null,
      distanceM,
      source: "test",
    });
    await db2.insert(exercises).values([
      run("5k", dayAt(170), 5000, 30),
      run("3k", dayAt(160), 3000, 15), // fastest: 2400 m in 12 minutes
      run("sprint", dayAt(165), 2000, 5), // too short to project
      run("old", dayAt(50), 4000, 15), // outside the 90-day lookback
      run("walk", dayAt(155), 2000, 20, "WALKING"),
    ]);

    // Fitbit is the default: the runs do not change the value.
    const fitbit = await getFitness(ctxFor(db2));
    expect(fitbit.vo2Source).toBe("fitbit");
    expect(fitbit.vo2.value?.source).not.toBe("cooper");

    const cooperCtx = { ...ctxFor(db2), profile: { ...PROFILE, vo2MaxSource: "cooper" as const } };
    const vm = await getFitness(cooperCtx);
    expect(vm.vo2Source).toBe("cooper");
    expect(vm.vo2.value).toMatchObject({ source: "cooper", sourceDay: dayAt(160), basis: { distanceM: 3000, minutes: 15 } });
    expect(vm.vo2.value!.value).toBeCloseTo((2400 - 504.9) / 44.73, 10);
    expect(vm.vo2.provisional).toBe(true);
    expect(vm.trend.points.find((p) => p.day === dayAt(160))).toMatchObject({ provisional: true });
    expect(vm.trend.points.find((p) => p.day === dayAt(160))!.value).toBeCloseTo(vm.vo2.value!.value, 10);

    // The hub shows the same estimate, labelled Estimate.
    const hub = await getHealthHub(cooperCtx);
    expect(hub.vo2Source).toBe("cooper");
    expect(hub.fitness.value?.vo2max).toBeCloseTo(vm.vo2.value!.value, 10);
    expect(hub.fitness.provisional).toBe(true);

    // The coach asks for Fitbit explicitly, whatever the profile says.
    const coach = await getHealthHub(cooperCtx, { vo2Source: "fitbit" });
    expect(coach.vo2Source).toBe("fitbit");
    expect(coach.fitness.value?.vo2max).toBeCloseTo(fitbit.vo2.value!.value, 10);

    // No qualifying run: an empty Cooper value, not Fitbit history.
    await db2.delete(exercises);
    const empty = await getFitness(cooperCtx);
    expect(empty.vo2.value).toBeNull();
    expect(empty.vo2.reason).toBe("no_data");
    expect(fitbit.vo2.value).not.toBeNull();
  });
});

describe("getHealthspan factors", () => {
  it("each factor carries its 6-month and 30-day means, how it stands and its Trend View", async () => {
    const vm = await getHealthspan(dayAt(170), ctxFor(db));
    const shown = vm.contributors.filter((c) => c.metric.value !== null);
    expect(shown.length).toBeGreaterThan(5);
    for (const c of shown) {
      expect(c.recent, c.key).not.toBeNull();
      expect(c.state?.title, c.key).toMatch(/^(Outperforming|On track|Room to improve)$/);
    }
    expect(Object.fromEntries(vm.contributors.map((c) => [c.key, c.trendHref]))).toMatchObject({
      sleepHours: "/trend/hours",
      sri: "/trend/consistency",
      zone13: "/trend/zones13",
      restingHr: "/trend/rhr",
      vo2max: "/trend/vo2max",
      leanMass: "/trend/lean_mass",
    });
  });
});
