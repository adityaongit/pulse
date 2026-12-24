import { Activity, BedDouble, Brain, Gauge, Moon, Timer } from "lucide-react"
import { cn } from "@/lib/utils"
import type { ChipTone } from "@/lib/bands"
import { formatValue, MISSING } from "@/lib/format"
import type { Metric } from "@/lib/reasons"
import type { HrvStatusVM, TrainingEffectVM, TrainingVM } from "@/server/queries/training"
import { SectionShell } from "@/components/shells/SectionShell"
import { CAPTION, LABEL, StatusChip, ValueUnit } from "./primitives"
import { ReasonPlaceholder } from "./ReasonPlaceholder"
import { ReadyAt } from "./ClockText"

const LINE = "max-w-[65ch] text-[15px] leading-[22px] text-pretty text-foreground-secondary"
const paragraphs = (...ps: string[]) => (
  <>
    {ps.map((p) => (
      <p key={p}>{p}</p>
    ))}
  </>
)

/** "13 h", "1 h 30 min". */
export function hoursText(h: number) {
  const total = Math.round(h * 60)
  const min = total % 60
  return `${Math.floor(total / 60)} h${min ? ` ${min} min` : ""}`
}

/** A score's number and unit with its band as a chip, then a caption. */
export function StatHero({ value, unit, band, tone, caption }: { value: string; unit?: string; band: string; tone: ChipTone; caption?: string | null }) {
  return (
    <div>
      <p className="flex flex-wrap items-center gap-3">
        <ValueUnit value={value} unit={unit} className="font-numeric text-4xl leading-10 font-bold tracking-[-0.01em]" />
        <StatusChip tone={tone}>{band}</StatusChip>
      </p>
      {caption && <p className={cn(CAPTION, "mt-1 tabular-nums")}>{caption}</p>}
    </div>
  )
}

/** A label and a value that is not a plain metric; `word` sets a word in body type instead of the number font. */
export function StatRow({ icon, label, caption, value, unit, word }: { icon?: React.ReactNode; label: string; caption?: React.ReactNode; value: string; unit?: string; word?: boolean }) {
  return (
    <li className="flex min-h-14 items-center gap-3 py-2">
      {icon && (
        <span aria-hidden className="grid size-5 shrink-0 place-items-center text-muted-foreground [&_svg]:size-5 [&_svg]:stroke-[1.75]">
          {icon}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className={cn(LABEL, "block text-balance")}>{label}</span>
        {caption && <span className={cn(CAPTION, "mt-0.5 block text-pretty")}>{caption}</span>}
      </span>
      {word ? (
        <span className="max-w-1/2 text-right text-base leading-6 font-semibold">{value}</span>
      ) : (
        <ValueUnit value={value} unit={unit} className={cn("shrink-0 font-numeric text-xl leading-6 font-bold", value === MISSING && "text-muted-foreground")} />
      )}
    </li>
  )
}
const ROWS = "divide-y divide-border"

const FACTOR_ICON = { sleep: <Moon />, recoveryTime: <Timer />, hrv: <Activity />, load: <Gauge />, sleepHistory: <BedDouble />, stressHistory: <Brain /> }

/** Training Readiness (Strain): the score, what limits it, the recovery time left and each factor. */
export function TrainingReadinessCard({ vm, className }: { vm: TrainingVM; className?: string }) {
  const r = vm.readiness.value
  const rt = vm.recoveryTime.value
  return (
    <SectionShell
      variant="card"
      title="Training Readiness"
      level={2}
      className={className}
      info={{
        title: "Training Readiness",
        body: paragraphs(
          "How ready you are for hard training today, from 1 to 100. Last night’s sleep and your recovery time count most, then HRV, recent load, and your sleep and stress over the last few days.",
          "Recovery time is how long until you’re ready for another hard session. Each workout adds to it, and good sleep brings it down faster.",
          "95-100 Prime, 75-94 High, 50-74 Moderate, 25-49 Low, 1-24 Poor."
        ),
      }}
    >
      {!r ? (
        <ReasonPlaceholder reason={vm.readiness.reason} nightsLeft={vm.readiness.nightsLeft} size="md" copy={vm.readiness.reason === "calibrating" ? "Training Readiness needs a scored night and about 3 weeks of training data." : undefined} />
      ) : (
        <div className="space-y-3">
          <StatHero value={String(r.score)} unit="of 100" band={r.band} tone={r.tone} caption={vm.isToday && r.atWake !== null && r.atWake !== r.score ? `At wake ${r.atWake}` : null} />
          <p className={LINE}>{r.line}</p>
          <ul className={ROWS}>
            {rt && (
              <StatRow
                icon={<Timer />}
                label="Recovery time"
                caption={rt.hours <= 0 ? "Recovered" : vm.isToday && rt.readyAt !== null ? <ReadyAt at={rt.readyAt} hours={rt.hours} /> : null}
                value={hoursText(rt.hours)}
              />
            )}
            {r.factors.map((f) => f.value !== null && <StatRow key={f.key} icon={FACTOR_ICON[f.key]} label={f.label} value={String(f.value)} />)}
          </ul>
        </div>
      )}
    </SectionShell>
  )
}

/** Training Status (Strain): what recent training is doing to fitness, and the inputs that have a value. */
export function TrainingStatusCard({ status, className }: { status: TrainingVM["status"]; className?: string }) {
  const s = status.value
  return (
    <SectionShell
      variant="card"
      title="Training Status"
      level={2}
      className={className}
      info={{
        title: "Training Status",
        body: paragraphs(
          "What your recent training is doing to your fitness, from your recent load against your usual, your VO2 max trend and your HRV Status.",
          "It needs about 3 weeks of data, and a VO2 max or an HRV Status.",
          "Productive: building fitness. Maintaining: holding it. Recovery: a lighter stretch. Peaking: fitness up as load eases. Unproductive: fitness falling under steady load. Overreaching: load too high. Strained: HRV low under load. Detraining: far below your usual load."
        ),
      }}
    >
      {!s ? (
        <ReasonPlaceholder
          reason={status.reason}
          nightsLeft={status.nightsLeft}
          size="md"
          copy={status.reason === "calibrating" ? "Training Status needs about 3 weeks of training data." : status.reason === "no_data" ? "Training Status needs a VO2 max from Fitbit or an HRV Status." : undefined}
        />
      ) : (
        <div className="space-y-3">
          <StatusChip tone={s.tone}>{s.status}</StatusChip>
          <p className={LINE}>{s.line}</p>
          <ul className={ROWS}>
            {s.loadRatio !== null && <StatRow label="Recent load vs. usual" value={formatValue("decimal2", s.loadRatio)} />}
            {s.vo2PerMonth !== null && <StatRow label="VO2 max trend" value={formatValue("signed1", s.vo2PerMonth)} unit="a month" />}
            {s.hrv !== null && <StatRow label="HRV status" value={s.hrv} word />}
          </ul>
        </div>
      )}
    </SectionShell>
  )
}

/** A workout's Aerobic Training Effect, its main benefit and the recovery time it added (Activity). */
export function TrainingEffectCard({ te, className }: { te: TrainingEffectVM; className?: string }) {
  return (
    <SectionShell
      variant="card"
      title="Training effect"
      level={2}
      className={className}
      info={{
        title: "Training effect",
        body: paragraphs(
          "How much this workout improves your aerobic fitness, from 0 to 5. The same session counts for less the fitter and busier you are.",
          "Pulse estimates it from your heart rate and VO2 max. Without pace or power, it shows the aerobic effect only.",
          "0-0.9 No benefit, 1-1.9 Minor, 2-2.9 Maintaining, 3-3.9 Improving, 4-4.9 Highly improving, 5 Overreaching."
        ),
      }}
    >
      <div className="space-y-3">
        <StatHero value={formatValue("decimal1", te.te)} unit="of 5" band={te.label} tone={te.tone} />
        <div aria-hidden className="h-2 overflow-hidden rounded-full bg-dial-track">
          <div className="h-full rounded-full bg-strain" style={{ width: `${(te.te / 5) * 100}%` }} />
        </div>
        <ul className={ROWS}>
          <StatRow label="Main benefit" caption={te.benefitLine} value={te.benefit} word />
          {te.recoveryHours > 0 && <StatRow label="Adds recovery time" value={hoursText(te.recoveryHours)} />}
        </ul>
      </div>
    </SectionShell>
  )
}

const NIGHTS_H = 72
const BAR_TONE: Record<ChipTone, string> = { optimal: "var(--optimal)", warning: "var(--warning)", alert: "var(--recovery-red)", neutral: "var(--foreground-secondary)" }

/** The last 28 nights as bars against the usual range (the band) and the Low line; the last 7 in the status colour. */
function Nights({ vm }: { vm: HrvStatusVM }) {
  const values = vm.nights.flatMap((p) => (p.v === null ? [] : [p.v]))
  const lo = Math.min(vm.lowLine, ...values) * 0.9
  const hi = Math.max(vm.band.high, ...values) * 1.05
  const y = (v: number) => NIGHTS_H - ((v - lo) / Math.max(1e-6, hi - lo)) * NIGHTS_H
  const [low, high] = [Math.round(vm.band.low), Math.round(vm.band.high)]
  return (
    <svg viewBox={`0 0 280 ${NIGHTS_H}`} preserveAspectRatio="none" role="img" aria-label={`Last 4 weeks of nightly HRV against your usual range of ${low} to ${high} milliseconds`} className="h-18 w-full">
      <rect x={0} y={y(vm.band.high)} width={280} height={Math.max(2, y(vm.band.low) - y(vm.band.high))} fill="var(--optimal)" fillOpacity={0.16} />
      <rect x={0} y={y(vm.lowLine)} width={280} height={1} fill="var(--chart-grid)" />
      {vm.nights.map((p, i) => p.v !== null && <rect key={p.t} x={i * 10 + 1.5} y={Math.min(NIGHTS_H - 3, y(p.v))} width={7} height={Math.max(3, NIGHTS_H - y(p.v))} rx={1.5} fill={i >= vm.nights.length - 7 ? BAR_TONE[vm.tone] : "var(--foreground)"} fillOpacity={i >= vm.nights.length - 7 ? 1 : 0.22} />)}
    </svg>
  )
}

/** HRV Status (Recovery): the 7-day average of overnight HRV against your usual range, with the last 4 weeks. */
export function HrvStatusCard({ metric, className }: { metric: Metric<HrvStatusVM>; className?: string }) {
  const v = metric.value
  return (
    <SectionShell
      variant="card"
      title="HRV Status"
      level={2}
      className={className}
      info={{
        title: "HRV Status",
        body: paragraphs(
          "Your average overnight HRV over the last 7 nights, against your usual range. Your usual range comes from the 60 nights before that and needs 21 nights to form.",
          "Balanced: the 7-day average sits in your usual range. Unbalanced: above it, or a little below. Low: well below it, often a sign of strain, illness or poor sleep. A single night doesn’t move it much; a trend over days does."
        ),
      }}
    >
      {!v ? (
        <ReasonPlaceholder reason={metric.reason} nightsLeft={metric.nightsLeft} size="md" copy={metric.reason === "calibrating" ? "HRV Status needs 21 nights of HRV to learn your usual range." : undefined} />
      ) : (
        <div className="space-y-3">
          <StatHero value={formatValue("int", v.weekAverage)} unit="ms" band={v.status} tone={v.tone} caption="7-day average" />
          <p className={LINE}>{v.line}</p>
          <ul className={ROWS}>
            <StatRow label="Last night" value={formatValue("int", v.lastNight)} unit={v.lastNight === null ? undefined : "ms"} caption={v.lastNight === null ? "No HRV last night" : null} />
            <StatRow label="Usual range" value={`${formatValue("int", v.band.low)}–${formatValue("int", v.band.high)}`} unit="ms" />
          </ul>
          <Nights vm={v} />
        </div>
      )}
    </SectionShell>
  )
}
