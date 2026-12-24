import Link from "next/link"
import { Check, ChevronRight, Circle } from "lucide-react"
import type { HealthspanVM } from "@/server/queries/types"
import { CAPTION } from "@/components/metrics/primitives"
import { SectionShell } from "@/components/shells/SectionShell"

/** Days of data before the first Pulse Age. */
const FIRST_AGE_DAYS = 20
const GROUPS = [
  ["sleep", "Sleep"],
  ["strain", "Strain"],
  ["fitness", "Fitness"],
] as const
const ROW = "flex min-h-11 items-center gap-3"

function Body({ done, title, detail }: { done: boolean; title: string; detail: string }) {
  const Icon = done ? Check : Circle
  return (
    <>
      <Icon aria-hidden className={done ? "size-[18px] shrink-0 text-optimal" : "size-[18px] shrink-0 text-muted-foreground"} strokeWidth={2} />
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] leading-5 font-semibold">{title}</span>
        <span className={`${CAPTION} block tabular-nums`}>{detail}</span>
      </span>
      {done && <span className="sr-only">Done</span>}
    </>
  )
}

/** In place of Pace of Aging until the first Pulse Age exists: what it is waiting for. The optional height is asked here, where it is used. */
export function FirstAge({ first, contributors }: { first: NonNullable<HealthspanVM["firstAge"]>; contributors: HealthspanVM["contributors"] }) {
  const days = Math.min(first.days, FIRST_AGE_DAYS)
  return (
    <SectionShell variant="card" title="Build your first Pulse Age" info={false}>
      <ul className="space-y-2">
        <li className={ROW}>
          <Body done={days >= FIRST_AGE_DAYS} title="Recorded days" detail={`${days} of ${FIRST_AGE_DAYS} days`} />
        </li>
        {GROUPS.map(([group, title]) => {
          const all = contributors.filter((c) => c.group === group)
          const ready = all.filter((c) => first.measured.includes(c.key)).length
          return (
            <li key={group} className={ROW}>
              <Body done={ready === all.length} title={title} detail={`${ready} of ${all.length} measures ready`} />
            </li>
          )
        })}
        <li>
          <Link href="/settings?s=account" className={`${ROW} -mx-2 rounded-lg px-2 transition-[background-color] duration-150 ease-standard outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50`}>
            <Body done={first.heightCm !== null} title="Height" detail={first.heightCm !== null ? `${first.heightCm} cm` : "Optional. Adds lean body mass."} />
            <ChevronRight aria-hidden className="size-[18px] shrink-0 text-muted-foreground" strokeWidth={1.75} />
          </Link>
        </li>
      </ul>
    </SectionShell>
  )
}
