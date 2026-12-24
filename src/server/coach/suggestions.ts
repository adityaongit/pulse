import { suggestionsFor } from "@/core/algorithms/coachSuggestions";
import { loadDays, priorStats, todayOf, dayStrainOf, type QueryCtx } from "../queries/common";
import { addDays } from "../time";

export async function coachSuggestions(ctx: QueryCtx) {
  const today = todayOf(ctx);
  const rows = await loadDays(ctx, addDays(today, -30), today);
  const row = rows.get(today);
  const target = row?.strainTarget;
  return suggestionsFor({
    recovery: row?.recovery?.value ?? null,
    provisional: row?.recovery?.provisional ?? false,
    reason: row?.recovery?.reason === "band_not_worn" ? "awaiting_sleep_sync" : row?.recovery?.reason ?? null,
    hrv: row?.metrics?.hrvMs ?? null,
    hrvBaseline: priorStats(rows, today, (r) => r.metrics?.hrvMs).mean,
    asleepMinutes: row?.sleep?.main?.asleepMin ?? null,
    strain: dayStrainOf(row?.s1),
    targetHigh: target?.reason === null ? target.high : null,
  });
}
