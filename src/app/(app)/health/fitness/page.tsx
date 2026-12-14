import { connection } from "next/server"
import { cn } from "@/lib/utils"
import { DAY, formatDay, formatValue } from "@/lib/format"
import type { Vo2Source } from "@/core/algorithms/cooper"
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
import { SourceToggle } from "./SourceToggle"

export const metadata = { title: "Fitness" }

const BODY = "text-[15px] leading-[22px] text-pretty text-foreground-secondary"
// Both thresholds follow the pipeline: ACWR shows after 14 days of strain (readiness `minChronic`), fitness and fatigue
// after 14 days in a row (training load `minimumDays`).
const NO_LOAD = "Training load needs 14 days of strain."
const NO_FFS = "Fitness, fatigue and form need 14 days of strain in a row."

const INFO = {
  title: "About Fitness",
  body: (
    <p>
      Pulse shows Fitbit’s own VO2 max by default. Choose Cooper to estimate it from your fastest run in the last 90
      days: the run’s average pace is projected to 12 minutes, then{" "}
      <span className="font-numeric">(distance − 504.9) / 44.73</span>. Runs under 10 minutes are left out, and
      without a qualifying run Pulse says so instead of falling back. Either source is ranked against people of your
      age and sex from the FRIEND registry. Pulse Age always uses Fitbit’s value. Training load compares your last 7
      days of strain with your last 28 (the acute to chronic ratio); 0.8 to 1.3 is the usual sweet spot.
    </p>
  ),
}

const STATUS: Record<NonNullable<FitnessVM["trainingLoad"]["value"]>["status"], { word: string; body: string }> = {
  detraining: { word: "Detraining", body: "Detraining: your recent load is well below your usual. Fitness slowly drops if this lasts." },
  optimal: { word: "Optimal", body: "Optimal: your recent load matches what you are used to." },
  pushing: { word: "Pushing", body: "Pushing: load is rising faster than usual. Watch your Recovery." },
  high_risk: { word: "High risk", body: "High risk: load jumped well above your usual. Injury and illness risk rise." },
}
const CATEGORIES = ["Poor", "Fair", "Good", "Excellent", "Superior"]

function Hero({ vo2, source }: { vo2: FitnessVM["vo2"]; source: Vo2Source }) {
  const v = vo2.value
  const empty =
    source === "cooper"
      ? "No qualifying run in the last 90 days. Record a run of at least 10 minutes, or switch to Fitbit."
      : "No VO2 max yet. Fitbit estimates it from runs and resting heart rate."
  if (!v) return <EmptyState body={empty} />
  const caption =
    v.source === "cooper" && v.basis
      ? `Cooper 1968 estimate from your fastest run: ${formatValue("decimal1", v.basis.distanceM / 1000)} km on ${formatDay(v.sourceDay, DAY.monthDay)}`
      : v.source === "run"
        ? `From a run on ${formatDay(v.sourceDay, DAY.monthDay)}`
        : "Daily estimate from Fitbit"
  return (
    <div className="flex flex-col items-center gap-2 py-4 text-center">
      <ValueUnit value={formatValue("decimal1", v.value)} unit="ml/kg/min" className="font-numeric text-[64px] leading-none font-bold tracking-[-0.01em] md:text-[72px]" />
      <p className="flex items-center gap-3">
        <span className={LABEL}>VO2 max</span>
        <span className={cn(LABEL, categoryTone(v.category))}>{categoryWord(v.category)}</span>
      </p>
      <p className={CAPTION}>{caption}</p>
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
      hero={
        <div className="flex flex-col gap-6">
          <Hero vo2={vm.vo2} source={vm.vo2Source} />
          <SourceToggle source={vm.vo2Source} />
        </div>
      }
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
                  { from: 0.8, to: 1.3, tone: "optimal" },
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
        <SectionShell key="ffs" variant="card" title="Fitness, fatigue and form">
          {vm.loadReason ? (
            <ReasonPlaceholder reason={vm.loadReason.reason} size="md" copy={NO_FFS} />
          ) : (
            <>
              <LoadChart load={vm.load} />
              <p className={cn(CAPTION, "mt-2")}>Fitness is your 42-day load, fatigue your 7-day load, form the difference.</p>
            </>
          )}
        </SectionShell>,
      ]}
    />
  )
}
