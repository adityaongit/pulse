import Link from "next/link"
import { getGoalsDay } from "@/server/queries/goals"
import { CARD_BUTTON } from "@/components/metrics/primitives"
import { DetailShell } from "@/components/shells/DetailShell"
import { Card } from "@/components/ui/card"
import { pageDay, type SearchParams } from "../_lib/day"
import { GoalsList } from "../_lib/Goals"
import { GOALS_SETTINGS } from "../_lib/TargetRow"

export const metadata = { title: "Goals" }

/** Goals `/goals?d=`: the day's goals with their streaks and last 7 days, opened from Strain. */
export default async function GoalsPage({ searchParams }: PageProps<"/goals">) {
  const { d, today, ctx } = await pageDay(searchParams as SearchParams, "/goals")
  const vm = await getGoalsDay(d, ctx)
  return (
    <DetailShell
      title="Goals"
      backHref="/strain"
      dateSwitcher={{ mode: "day" }}
      primary={
        <div className="mx-auto flex w-full max-w-[640px] flex-col gap-4">
          <Card className="gap-0 px-4 py-1 xl:px-5">
            <GoalsList vm={vm} today={today} />
          </Card>
          <Link href={GOALS_SETTINGS} className={CARD_BUTTON}>
            Edit goals
          </Link>
        </div>
      }
    />
  )
}
