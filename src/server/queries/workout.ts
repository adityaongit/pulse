// What the live recorder starts from (`/workout/live`): today's stored Strain inputs, the zones and the figures its
// calories need. Read once when a recording starts, so a sync during it can't count the same minutes twice.
import { and, desc, eq, isNotNull, lte } from "drizzle-orm";
import type { LiveSetup } from "@/lib/live/recording";
import { dailyMetrics } from "../db/schema";
import { wholeYears } from "../time";
import { loadDays, todayOf, type QueryCtx } from "./common";

export async function getLiveSetup(ctx: QueryCtx): Promise<LiveSetup> {
  const { db, userId, profile } = ctx;
  const today = todayOf(ctx);
  const m = dailyMetrics;
  const [days, [weighed]] = await Promise.all([
    loadDays(ctx, today, today),
    db.select({ kg: m.weightKg }).from(m).where(and(eq(m.userId, userId), lte(m.day, today), isNotNull(m.weightKg))).orderBy(desc(m.day)).limit(1),
  ]);
  const row = days.get(today);
  const st = row?.s1?.engine?.strain;
  const t = row?.strainTarget;
  return {
    maxHr: st?.maxHr ?? profile.engineMaxHr,
    zones: profile.hrZones,
    base: st ? { units: st.passiveUnits + st.workoutUnits, steps: st.steps } : null,
    target: t?.reason === null ? [t.low, t.high] : null,
    body: weighed?.kg ? { age: wholeYears(profile.birthDate, today), weightKg: weighed.kg, sex: profile.sex } : null,
  };
}
