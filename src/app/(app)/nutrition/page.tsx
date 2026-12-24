import { cn } from "@/lib/utils"
import { DATA_COLORS, type DataColor } from "@/lib/bands"
import { DAY, formatDay, formatValue } from "@/lib/format"
import { MACRO_LABEL, MACRO_LIMITS, MACROS, ZONE_TOKEN } from "@/lib/nutrition"
import { todayOf, userCtx } from "@/server/queries/common"
import { getLog } from "@/server/queries/log"
import { getNutrition, type Averages, type NutritionVM } from "@/server/queries/nutrition"
import { CalorieBalanceChart } from "@/components/charts/CalorieBalanceChart"
import { KeyStatRow } from "@/components/metrics/KeyStatRow"
import { CAPTION, LABEL, ValueUnit } from "@/components/metrics/primitives"
import { ScoreDial } from "@/components/metrics/ScoreDial"
import { DetailShell } from "@/components/shells/DetailShell"
import { SectionShell } from "@/components/shells/SectionShell"
import { Card } from "@/components/ui/card"
import { DayLog } from "../journal/DayLog"
import { Log } from "../journal/Log"
import { GOALS_SETTINGS } from "../_lib/TargetRow"
import { History } from "./History"

export const metadata = { title: "Nutrition" }

const INFO = {
  title: "How Pulse counts food",
  body: "Totals are the food in Google Health, from every app that logs there, plus what you logged in Pulse since the last sync. A food counts once.",
}
const MACRO_COLOR: Record<"protein" | "carbs" | "fat", DataColor> = { protein: "strain", carbs: "optimal", fat: "warning" }
const grouped = (v: number | null) => formatValue("grouped", v)

/** Nutrition `/nutrition`: today's food against the person's targets, opened from the Health hub. */
export default async function NutritionPage() {
  const ctx = await userCtx()
  const [vm, log] = await Promise.all([getNutrition(ctx), getLog(todayOf(ctx), ctx)])
  const { totals, targets } = vm
  const goal = targets.kcal.value
  const hasBalance = vm.balance.some((d) => d.kcalIn !== null || d.kcalOut !== null)

  return (
    <DetailShell
      title="Nutrition"
      info={INFO}
      backHref="/health"
      notch
      hero={
        <ScoreDial
          variant="stat"
          size="lg"
          label="kcal"
          value={totals.kcal}
          reason={totals.kcal === null ? "no_data" : null}
          max={goal}
          format="grouped"
          color={totals.kcal !== null && totals.kcal > goal ? "warning" : "energy-active"}
        />
      }
      summary={<Today vm={vm} />}
      primary={
        <SectionShell variant="section" title="Today’s food">
          <DayLog vm={log} foodOnly />
          <Log vm={log} sheetOnly />
        </SectionShell>
      }
      secondary={[
        hasBalance && (
          <SectionShell
            key="balance"
            variant="card"
            level={2}
            title="Calories in vs. out"
            info={{ title: "Calories in vs. out", body: "Under is below 90% of your daily goal, In zone is 90 to 110%, Over is above 110%. Today is still running." }}
          >
            <Balance days={vm.balance} goal={goal} />
          </SectionShell>
        ),
        <SectionShell
          key="targets"
          variant="card"
          level={2}
          title="Daily targets"
          info={{
            title: "Daily targets",
            body: MACROS.map((k) => (
              <p key={k}>
                {MACRO_LABEL[k]}: {targets[k].basis}
              </p>
            )),
          }}
          action={{ label: "Edit", href: `${GOALS_SETTINGS}#nutrition` }}
        >
          <div className="divide-y divide-border">
            {MACROS.map((k) => (
              <KeyStatRow
                key={k}
                variant="row"
                label={MACRO_LABEL[k]}
                caption={targets[k].custom ? "Yours" : "Suggested"}
                metric={{ value: targets[k].value, reason: null, provisional: false }}
                unit={MACRO_LIMITS[k].unit}
                format="grouped"
                direction="none"
              />
            ))}
          </div>
        </SectionShell>,
        vm.month.days > 0 && (
          <SectionShell
            key="averages"
            variant="card"
            level={2}
            title="Daily averages"
            info={{ title: "Daily averages", body: "Over the days with food logged, before today. A day you logged nothing doesn’t pull the average down." }}
          >
            <div className="grid grid-cols-2 gap-3">
              <AverageTile title="Last 7 days" a={vm.week} />
              <AverageTile title="Last 30 days" a={vm.month} />
            </div>
          </SectionShell>
        ),
        <SectionShell key="history" variant="card" level={2} title="Day by day" className={hasBalance === vm.month.days > 0 ? undefined : "xl:col-span-2"} info={{ title: "Day by day", body: "Today is still running. The dashed line is your target." }}>
          <History history={vm.history} targets={targets} today={vm.today} />
        </SectionShell>,
      ].filter(Boolean)}
    />
  )
}

/** Calories left, then the three macros as small rings against their targets. */
function Today({ vm: { totals, targets } }: { vm: NutritionVM }) {
  const goal = targets.kcal.value
  const left = goal - (totals.kcal ?? 0)
  return (
    <Card className="gap-4 px-4 py-4 ring-0">
      <div className="flex flex-col items-center gap-1 text-center tabular-nums">
        <p className={LABEL}>{totals.kcal === null ? "Nothing logged today" : "Today so far"}</p>
        <p className="text-[15px] leading-[22px] text-foreground-secondary">of {grouped(goal)} kcal</p>
        <p className={CAPTION}>{left > 0 ? `${grouped(left)} kcal left of your target` : left < 0 ? `${grouped(-left)} kcal over your target` : "Calorie target reached"}</p>
      </div>
      <div className="grid grid-cols-3 divide-x divide-border">
        {(["protein", "carbs", "fat"] as const).map((k) => (
          <div key={k} className="flex min-w-0 flex-col items-center gap-1">
            <ScoreDial variant="stat" size="sm" label={MACRO_LABEL[k]} value={totals[k]} reason={totals[k] === null ? "no_data" : null} max={targets[k].value || 1} color={MACRO_COLOR[k]} />
            <p className={cn(CAPTION, "tabular-nums")}>of {targets[k].value} g</p>
          </div>
        ))}
      </div>
    </Card>
  )
}

const ZONES = [
  ["under", "Under"],
  ["in", "In zone"],
  ["over", "Over"],
] as const

/** Today as one line and its balance, then seven days as bars: in by its zone, out grey. */
function Balance({ days, goal }: { days: NutritionVM["balance"]; goal: number }) {
  const { kcalIn, kcalOut } = days[days.length - 1]
  const net = kcalIn === null || kcalOut === null ? null : Math.round(kcalIn - kcalOut)
  const parts = [kcalIn === null ? "No food logged today" : `${grouped(kcalIn)} kcal in`, kcalOut === null ? "No calories burned yet today" : `${grouped(kcalOut)} kcal out`]
  return (
    <div className="flex flex-col gap-3">
      <div className="space-y-1 tabular-nums">
        <p className="text-[17px] leading-6 font-bold text-balance">{parts.join(" · ")}</p>
        <p className="text-sm leading-5">Daily goal {grouped(goal)} kcal</p>
        {net !== null && (
          <p className="text-sm leading-5 font-semibold">{net === 0 ? "Calories in and out are even so far" : `${grouped(Math.abs(net))} kcal ${net < 0 ? "deficit" : "surplus"} so far`}</p>
        )}
      </div>
      <CalorieBalanceChart
        summary={`Calories in versus calories out, last 7 days. Daily goal ${grouped(goal)} kcal.`}
        data={days.map((d) => ({ ...d, label: formatDay(d.day, { weekday: "short" }), title: formatDay(d.day, DAY.short) }))}
        goal={goal}
      />
      <ul className="flex flex-wrap gap-x-4 gap-y-1">
        {[...ZONES.map(([z, label]) => [label, DATA_COLORS[ZONE_TOKEN[z]].bg] as const), ["Calories out", "bg-foreground/28"] as const].map(([label, bg]) => (
          <li key={label} className={cn(CAPTION, "flex items-center gap-1.5")}>
            <span aria-hidden className={cn("size-2.5 rounded-[2px]", bg)} />
            {label}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** One period's daily averages: calories, then the macros and the days they cover. */
function AverageTile({ title, a }: { title: string; a: Averages }) {
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-xl bg-inset p-3">
      <h3 className="text-[10px] leading-3 font-bold tracking-[0.1em] text-foreground-secondary uppercase">{title}</h3>
      {a.days === 0 ? (
        <p className={CAPTION}>No days with food logged yet</p>
      ) : (
        <>
          <ValueUnit value={grouped(a.kcal)} unit="kcal" className="font-numeric text-[30px] leading-9 font-bold tracking-[-0.01em]" />
          <p className={cn(CAPTION, "tabular-nums")}>
            {(["protein", "carbs", "fat"] as const).map((k) => `${formatValue("int", a[k])} g ${k}`).join(" · ")}
          </p>
          <p className={cn(CAPTION, "tabular-nums")}>
            {a.days} of {a.span} days
          </p>
        </>
      )}
    </div>
  )
}
