import { connection } from "next/server"
import { cn } from "@/lib/utils"
import { DAY, formatDay, formatValue } from "@/lib/format"
import { userCtx } from "@/server/queries/common"
import { getFitness } from "@/server/queries/health"
import type { FitnessVM } from "@/server/queries/types"
import { TrendChart } from "@/components/charts/TrendChart"
import { CAPTION, LABEL, MetricTags, StatusChip, ValueUnit } from "@/components/metrics/primitives"
import { ReasonPlaceholder } from "@/components/metrics/ReasonPlaceholder"
import { TickScale } from "@/components/metrics/TickScale"
import { DetailShell } from "@/components/shells/DetailShell"
import { EmptyState } from "@/components/shells/EmptyState"
import { SectionShell } from "@/components/shells/SectionShell"
import { categoryTone, categoryWord, ordinal } from "../format"
import { LoadChart } from "./LoadChart"

export const metadata = { title: "Fitness" }

const BODY = "text-[15px] leading-[22px] text-pretty text-foreground-secondary"
// The engine's load calibrates until its confidence reaches 0.35: active days in the last 42, and recent ones.
const NO_LOAD = "Needs workouts on about 10 of the last 42 days, a few of them recent."

const INFO = {
  title: "About Fitness",
  body: (
    <p>
      VO2 max is the most oxygen your body can use during hard exercise. Pulse ranks it against people of your age and sex from the FRIEND registry.
      Training load compares your last week of workout load with your last six weeks. 0.8 to 1.5 is optimal; 1.5 and above is a spike.
    </p>
  ),
}

const STATUS: Record<NonNullable<FitnessVM["trainingLoad"]["value"]>["status"], { word: string; body: string }> = {
  detraining: { word: "Detraining", body: "Your recent load is below your usual and your fitness is falling." },
  optimal: { word: "Optimal", body: "Your recent load matches what you are used to." },
  pushing: { word: "Pushing", body: "Load is above your usual while your Recovery is low. Ease off." },
  high_risk: { word: "High risk", body: "Load jumped well above your usual. Injury and illness risk rise." },
}
const CATEGORIES = ["Poor", "Fair", "Good", "Excellent", "Superior"]

function Hero({ vo2 }: { vo2: FitnessVM["vo2"] }) {
  const v = vo2.value
  if (!v) return <EmptyState body="No VO2 max yet. Fitbit estimates it from runs and resting heart rate." />
  return (
    <div className="flex flex-col items-center gap-2 py-4 text-center">
      <ValueUnit value={formatValue("decimal1", v.value)} unit="ml/kg/min" className="font-numeric text-[64px] leading-none font-bold tracking-[-0.01em] md:text-[72px]" />
      <p className="flex items-center gap-3">
        <span className={LABEL}>VO2 max</span>
        <span className={cn(LABEL, categoryTone(v.category))}>{categoryWord(v.category)}</span>
      </p>
      <p className={CAPTION}>{v.source === "run" ? `From a run on ${formatDay(v.sourceDay, DAY.monthDay)}` : v.source === "daily" ? "Daily estimate from Fitbit" : "Pulse estimate from resting heart rate and activity"}</p>
      {vo2.provisional && <MetricTags extra={["estimate"]} />}
    </div>
  )
}

/** Fitness `/health/fitness` (spec §7.10): latest values, no date switcher. */
export default async function FitnessPage() {
  await connection()
  const vm = await getFitness(await userCtx())
  const v = vm.vo2.value
  const tl = vm.trainingLoad.value

  return (
    <DetailShell
      title="Fitness"
      info={INFO}
      hero={<Hero vo2={vm.vo2} />}
      summary={
        v && (
          <SectionShell variant="card" title="Percentile">
            <TickScale
              variant="marker"
              label="VO2 max percentile"
              metric={{ value: v.percentile, reason: null, provisional: false }}
              min={0}
              max={100}
              format="int"
              describe={`${categoryWord(v.category)} for ${v.sex === "male" ? "men" : "women"} ${v.ageBand}`}
              bands={[
                { from: 0, to: 39.9, tone: "warning" },
                { from: 60, to: 100, tone: "optimal" },
              ]}
              ends={["0", "50", "100"]}
            />
            <div aria-hidden className={cn(CAPTION, "mt-2 grid grid-cols-5 text-center")}>
              {CATEGORIES.map((c) => (
                <span key={c} className={cn("truncate", c === categoryWord(v.category) && "font-bold text-foreground")}>
                  {c}
                </span>
              ))}
            </div>
            <p className={cn(CAPTION, "mt-3")}>
              {ordinal(v.percentile)} percentile for {v.sex === "male" ? "men" : "women"} {v.ageBand} (FRIEND registry).
            </p>
          </SectionShell>
        )
      }
      primary={
        <SectionShell variant="card" title="VO2 max trend">
          <TrendChart
            label="VO2 max"
            data={{ value: vm.trend.points.map((p) => ({ date: p.day, value: p.value })), reason: null, provisional: false }}
            unit="ml/kg/min"
            format="decimal1"
            colorBy="single"
            line
            direction="up"
            defaultRange="6m"
          />
        </SectionShell>
      }
      secondary={[
        <SectionShell key="load" variant="card" title="Training load">
          {tl ? (
            <div className="space-y-4">
              <p className="flex items-center gap-3">
                <span className="font-numeric text-4xl leading-10 font-bold tracking-[-0.01em] tabular-nums">{formatValue("decimal2", tl.acwr)}</span>
                <StatusChip tone={tl.tone}>{STATUS[tl.status].word}</StatusChip>
              </p>
              <TickScale
                variant="marker"
                label="Training load"
                metric={vm.trainingLoad.value ? { value: tl.acwr, reason: null, provisional: false } : null}
                min={0.5}
                max={2}
                format="decimal2"
                bands={[
                  { from: 0.8, to: 1.49, tone: "optimal" },
                  { from: 1.5, to: 2, tone: "warning" },
                ]}
                ends={["0.5", "1.0", "1.5", "2.0"]}
              />
              <p className={BODY}>{STATUS[tl.status].body}</p>
            </div>
          ) : (
            <ReasonPlaceholder reason="calibrating" size="md" copy={NO_LOAD} />
          )}
        </SectionShell>,
        <SectionShell key="ffs" variant="card" title="Load and form">
          {vm.loadReason ? (
            <ReasonPlaceholder reason={vm.loadReason.reason} size="md" copy={NO_LOAD} />
          ) : (
            <>
              <LoadChart load={vm.load} />
              <p className={cn(CAPTION, "mt-2")}>Long-term load is your last 42 days of workouts, short-term your last 7, and form the difference.</p>
            </>
          )}
        </SectionShell>,
      ]}
    />
  )
}
