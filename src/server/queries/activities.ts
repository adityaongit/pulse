import { periodBounds, previousPeriod } from "@/core/algorithms/reports";
import { addDays } from "../time";
import { and, eq, lt } from "drizzle-orm";
import { exercises } from "../db/schema";
import { detectedItem, getActivityCost } from "./activityCost";
import { activityItem, exercisesBetween, loadDays, type QueryCtx, todayOf, dayStrainOf } from "./common";
import { travelTotals } from "./travelTotals";
import type { ActivitiesVM } from "./types";

/** Days per page of `/activities`; "Show older" adds another page. */
export const ACTIVITY_PAGE_DAYS = 30;

/**
 * Activities `/activities`: every workout in the last `days` days, newest first, grouped by local day. Only days with a
 * workout get a group, except today, which always leads so the page answers "anything yet today?".
 */
export async function getActivities(days = ACTIVITY_PAGE_DAYS, ctx: QueryCtx): Promise<ActivitiesVM> {
  const today = todayOf(ctx);
  const from = addDays(today, -(days - 1));
  // The totals beside a sport reach back to the start of last month, further than a one-page list.
  const lastMonth = periodBounds(previousPeriod(today.slice(0, 7))).start;
  const [rows, all, olderRows, cost] = await Promise.all([
    loadDays(ctx, from, today),
    exercisesBetween(ctx, lastMonth < from ? lastMonth : from, today),
    ctx.db
      .select({ id: exercises.id })
      .from(exercises)
      .where(and(eq(exercises.userId, ctx.userId), lt(exercises.day, from)))
      .limit(1),
    getActivityCost(ctx),
  ]);
  const byDay = new Map<string, typeof all>([[today, []]]);
  for (const e of all) if (e.day >= from) byDay.set(e.day, [...(byDay.get(e.day) ?? []), e]);

  for (const [day, row] of rows) if (row.detected.length && !byDay.has(day)) byDay.set(day, []);

  const groups = [...byDay.keys()]
    .sort((a, b) => b.localeCompare(a))
    .map((day) => {
      const row = rows.get(day);
      const items = byDay.get(day)!.map((e) => activityItem(e, row)).sort((a, b) => b.start - a.start);
      const minutes = items.reduce((m, a) => m + (a.end - a.start) / 60_000, 0);
      return {
        day,
        items,
        minutes,
        steps: row?.metrics?.steps ?? null,
        dayStrain: dayStrainOf(row?.s1),
        detected: (row?.detected ?? []).map(detectedItem).sort((a, b) => b.start - a.start),
      };
    });
  const older = olderRows.length > 0;
  return { today, days, groups, older, cost, totals: travelTotals(all, today) };
}
