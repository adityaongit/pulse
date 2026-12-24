import Link from "next/link"
import { rangeLabel } from "@/lib/format"
import { getWeeklyPlan } from "@/server/queries/weeklyPlan"
import { CARD_BUTTON } from "@/components/metrics/primitives"
import { DetailShell } from "@/components/shells/DetailShell"
import { Card } from "@/components/ui/card"
import { pageDay, type SearchParams } from "../_lib/day"
import { GOALS_SETTINGS } from "../_lib/TargetRow"
import { onTrackText, weekTitle, WeeklyPlanList } from "../_lib/WeeklyPlan"

export const metadata = { title: "Weekly plan" }

const WHY = {
  title: "Why these",
  body: "These are the habits Pulse Age scores. The defaults follow the WHO’s 150 moderate or 75 vigorous minutes and two strength days a week, about 8,000 steps a day, and a steady sleep schedule. A tick on a bar marks where an even pace would be by now.",
}

/** Weekly plan `/weekly-plan?d=`: the week holding the day against the person's weekly targets, opened from Strain. */
export default async function WeeklyPlanPage({ searchParams }: PageProps<"/weekly-plan">) {
  const { d, today, ctx } = await pageDay(searchParams as SearchParams, "/weekly-plan")
  const vm = await getWeeklyPlan(d, ctx)
  const range = rangeLabel(vm.monday, vm.sunday)
  return (
    <DetailShell
      title={weekTitle(vm)}
      subtitle={vm.items.some((it) => it.value !== null) ? `${range} · ${onTrackText(vm)}` : range}
      info={WHY}
      backHref="/strain"
      dateSwitcher={{ mode: "day" }}
      primary={
        <div className="mx-auto flex w-full max-w-[640px] flex-col gap-4">
          <Card className="gap-0 px-4 py-1 xl:px-5">
            <WeeklyPlanList vm={vm} today={today} />
          </Card>
          <div className="grid grid-cols-2 gap-3">
            <Link href={GOALS_SETTINGS} className={CARD_BUTTON}>
              Edit targets
            </Link>
            <Link href="/health/healthspan" className={CARD_BUTTON}>
              Pulse Age
            </Link>
          </div>
        </div>
      }
    />
  )
}
