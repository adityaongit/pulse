"use client"

import * as React from "react"
import { Beef, Droplets, Flame, Timer, Wheat } from "lucide-react"
import { toast } from "sonner"
import { isDefaultPlan, MIN_SESSION, parsePlanTarget, PLAN_DEFAULTS, PLAN_KEYS, withPlanEnabled, withPlanTarget, type PlanSettings } from "@/core/algorithms/weeklyPlan"
import { DEFAULT_GOALS, GOAL_KEYS, GOAL_META, isDefaultGoals, parseNumber, TARGET_LIMITS, withGoal, withTarget, type Goals, type TargetKey } from "@/lib/goals"
import { MACRO_LABEL, MACRO_LIMITS, MACROS, NO_CUSTOM, parseMacro, resolveTargets, type CustomTargets, type Macro, type TargetBasis } from "@/lib/nutrition"
import { cn } from "@/lib/utils"
import { PLAN_META, planErrorText } from "@/lib/weeklyPlan"
import type { ActionResult } from "@/server/actions/journal"
import { saveGoals, saveNutritionTargets, savePlan } from "@/server/actions/goals"
import { SectionShell } from "@/components/shells/SectionShell"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { HashScroll } from "../_lib/HashScroll"
import { goalIcon, PLAN_ICON } from "../_lib/TargetRow"

const BODY = "max-w-[65ch] text-[13px] leading-[18px] text-pretty text-muted-foreground"

/** The settings as shown now; a change saves the whole of it, and one the server refuses goes back with its reason. */
function useSaved<T>(initial: T, action: (v: T) => Promise<ActionResult>) {
  const [value, setValue] = React.useState(initial)
  // Bumped by a reset or a refused save, so the fields drop what was typed.
  const [version, setVersion] = React.useState(0)
  const saved = React.useRef(initial)
  const save = async (next: T, done?: string) => {
    setValue(next)
    if (done) setVersion((n) => n + 1)
    const r = await action(next).catch(() => ({ ok: false as const, error: "Couldn’t save. Try again." }))
    if (r.ok) {
      saved.current = next
      if (done) toast.success(done)
      return
    }
    setValue(saved.current)
    setVersion((n) => n + 1)
    toast.error(r.error)
  }
  return { value, version, save }
}

type RowProps = { icon: React.ReactNode; label: string; on?: boolean; error?: string | null; errorId?: string; children: React.ReactNode }

/** One target: icon and name, its control at the right, and its error under the row at full width. Off, the row dims. */
function TargetSetting({ icon, label, on = true, error, errorId, children }: RowProps) {
  return (
    <div className="py-1">
      <div className={cn("flex min-h-13 items-center gap-3", !on && "text-muted-foreground")}>
        <span aria-hidden className="grid size-5 shrink-0 place-items-center [&_svg]:size-5 [&_svg]:stroke-[1.75]">{icon}</span>
        <span className="min-w-0 flex-1 text-[15px] leading-[22px]">{label}</span>
        {children}
      </div>
      {error && <p id={errorId} role="alert" className="pb-2 pl-8 text-[13px] leading-[18px] font-medium text-recovery-red-text">{error}</p>}
    </div>
  )
}

type NumberSettingProps = {
  icon: React.ReactNode
  label: string
  unit: string
  /** What is stored, as text; empty when the target is off or follows a suggestion. */
  value: string
  /** Shown in grey in an empty box. */
  placeholder?: string
  on?: boolean
  decimals?: number
  /** Saves the typed text, or returns why it can't be. */
  onCommit: (text: string) => string | null
}

/** A target's number with its unit inside the box, saved when the person leaves the field or presses Enter. */
function NumberSetting({ icon, label, unit, value, placeholder = "Off", on, decimals = 0, onCommit }: NumberSettingProps) {
  const [draft, setDraft] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const id = React.useId()
  const commit = () => {
    if (draft === null) return
    const problem = draft.trim() === value ? null : onCommit(draft)
    setError(problem)
    // A rejected number stays in view with its error.
    if (!problem) setDraft(null)
  }
  return (
    <TargetSetting icon={icon} label={label} on={on} error={error} errorId={id}>
      <span
        className={cn(
          "flex h-11 w-32 shrink-0 items-center gap-1 rounded-xl bg-field px-3 focus-within:ring-2 focus-within:ring-foreground/70",
          error && "ring-2 ring-recovery-red-text"
        )}
      >
        <input
          type="text"
          inputMode={decimals ? "decimal" : "numeric"}
          autoComplete="off"
          value={draft ?? value}
          placeholder={placeholder}
          aria-label={`${label} target, ${unit}`}
          aria-invalid={!!error || undefined}
          aria-describedby={error ? id : undefined}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && commit()}
          className="w-full min-w-0 bg-transparent text-right text-base text-foreground tabular-nums outline-none placeholder:text-muted-foreground"
        />
        {(draft ?? value) || placeholder !== "Off" ? <span aria-hidden className="shrink-0 text-[13px] text-muted-foreground">{unit}</span> : null}
      </span>
    </TargetSetting>
  )
}

const Reset = ({ children, ...props }: React.ComponentProps<typeof Button>) => (
  <Button variant="secondary" size="touch" className="mt-3 w-full" {...props}>
    {children}
  </Button>
)

/** Daily goals and the weekly Active Zone Minutes. A cleared goal is off, its number kept for when it is turned on again. */
function GoalTargets({ goals: initial }: { goals: Goals }) {
  const { value: goals, version, save } = useSaved(initial, saveGoals)
  const field = (k: Exclude<TargetKey, "azmWeek">) => (
    <NumberSetting
      key={k}
      icon={goalIcon(k)}
      label={GOAL_META[k].label}
      unit={TARGET_LIMITS[k].unit}
      decimals={TARGET_LIMITS[k].decimals}
      on={goals.enabled[k]}
      value={goals.enabled[k] ? String(goals.targets[k]) : ""}
      onCommit={(text) => {
        if (!text.trim()) return void save(withGoal(goals, k, false)), null
        const r = parseNumber(TARGET_LIMITS[k], text)
        if (r.error === null) void save(withGoal(withTarget(goals, k, r.value), k, true))
        return r.error
      }}
    />
  )
  return (
    <SectionShell variant="card" level={2} title="Daily goals">
      <p className={BODY}>Clear a number to turn it off.</p>
      <div key={version} className="mt-1 divide-y divide-border">
        {GOAL_KEYS.map((k) =>
          k === "sleep" ? (
            <TargetSetting key={k} icon={goalIcon(k)} label="Sleep, your sleep need" on={goals.enabled.sleep}>
              <Switch checked={goals.enabled.sleep} onCheckedChange={(on) => void save(withGoal(goals, "sleep", on))} aria-label="Sleep goal" />
            </TargetSetting>
          ) : (
            field(k)
          )
        )}
        <NumberSetting
          icon={goalIcon("azm")}
          label="Active Zone Minutes a week"
          unit="min"
          on={goals.enabled.azm}
          value={String(goals.targets.azmWeek)}
          onCommit={(text) => {
            const r = parseNumber(TARGET_LIMITS.azmWeek, text)
            if (r.error === null) void save(withTarget(goals, "azmWeek", r.value))
            return r.error
          }}
        />
      </div>
      <p className={cn(BODY, "mt-1")}>The week runs Monday to Sunday. Fitbit counts moderate minutes once and vigorous or peak minutes twice.</p>
      <Reset disabled={isDefaultGoals(goals)} onClick={() => void save(DEFAULT_GOALS, "Goals reset to Fitbit’s defaults")}>
        Reset to Fitbit defaults
      </Reset>
    </SectionShell>
  )
}

const MACRO_ICON: Record<Macro, React.ReactNode> = { kcal: <Flame />, protein: <Beef />, carbs: <Wheat />, fat: <Droplets /> }

/** Daily nutrition targets: a box holds the person's own number; empty, it shows Pulse's suggestion, worked out from the others. */
function NutritionTargets({ custom: initial, basis }: { custom: CustomTargets; basis: TargetBasis }) {
  const { value: custom, version, save } = useSaved(initial, saveNutritionTargets)
  const targets = resolveTargets(custom, basis)
  return (
    <SectionShell variant="card" level={2} title="Nutrition targets" id="nutrition">
      <p className={BODY}>Leave a box empty to use Pulse’s suggestion, shown in grey.</p>
      <div key={version} className="mt-1 divide-y divide-border">
        {MACROS.map((k) => (
          <NumberSetting
            key={k}
            icon={MACRO_ICON[k]}
            label={MACRO_LABEL[k]}
            unit={MACRO_LIMITS[k].unit}
            value={custom[k] === null ? "" : String(custom[k])}
            placeholder={String(targets[k].value)}
            onCommit={(text) => {
              const r = parseMacro(k, text)
              if (r.error === null) void save({ ...custom, [k]: r.value })
              return r.error
            }}
          />
        ))}
      </div>
      <Reset disabled={MACROS.every((k) => custom[k] === null)} onClick={() => void save(NO_CUSTOM, "Nutrition targets follow Pulse’s suggestions")}>
        Use Pulse’s suggestions
      </Reset>
    </SectionShell>
  )
}

const PLAN_INFO = {
  title: "Weekly plan",
  body: (
    <>
      <p>Weekly targets for the habits Pulse Age scores.</p>
      {PLAN_KEYS.map((k) => (
        <p key={k}>
          <strong className="font-semibold">{PLAN_META[k].label}.</strong> {PLAN_META[k].hint}
        </p>
      ))}
      <p>
        <strong className="font-semibold">Shortest session that counts.</strong> For runs and workouts. A shorter one, like a few auto-detected minutes, doesn’t count.
      </p>
    </>
  ),
}

function PlanTargets({ plan: initial }: { plan: PlanSettings }) {
  const { value: plan, version, save } = useSaved(initial, savePlan)
  return (
    <SectionShell variant="card" level={2} title="Weekly plan" info={PLAN_INFO}>
      <p className={BODY}>Weekly targets for the habits Pulse Age scores. Clear a number to turn it off.</p>
      <div key={version} className="mt-1 divide-y divide-border">
        {PLAN_KEYS.map((k) => (
          <NumberSetting
            key={k}
            icon={PLAN_ICON[k]}
            label={PLAN_META[k].label}
            unit={PLAN_META[k].unit}
            on={plan.enabled[k]}
            value={plan.enabled[k] ? String(plan.targets[k]) : ""}
            onCommit={(text) => {
              if (!text.trim()) return void save(withPlanEnabled(plan, k, false)), null
              const r = parsePlanTarget(k, text)
              if (r.value !== null) void save(withPlanEnabled(withPlanTarget(plan, k, r.value), k, true))
              return r.error && planErrorText(r.error)
            }}
          />
        ))}
        {(plan.enabled.runs || plan.enabled.workouts) && (
          <NumberSetting
            icon={<Timer />}
            label="Shortest session that counts"
            unit="min"
            value={String(plan.minSessionMin)}
            onCommit={(text) => {
              const r = parseNumber({ ...MIN_SESSION, decimals: 0, unit: "min" }, text)
              if (r.error === null) void save({ ...plan, minSessionMin: r.value })
              return r.error
            }}
          />
        )}
      </div>
      <Reset disabled={isDefaultPlan(plan)} onClick={() => void save(PLAN_DEFAULTS, "Weekly plan reset to its defaults")}>
        Reset weekly plan
      </Reset>
    </SectionShell>
  )
}

export type TargetSettingsProps = { goals: Goals; plan: PlanSettings; custom: CustomTargets; basis: TargetBasis }

/** Settings › Goals & zones: the daily goals, the nutrition targets and the Weekly plan's targets, each saved as it changes. */
export function TargetSettings({ goals, plan, custom, basis }: TargetSettingsProps) {
  return (
    <>
      <GoalTargets goals={goals} />
      <NutritionTargets custom={custom} basis={basis} />
      <PlanTargets plan={plan} />
      <HashScroll />
    </>
  )
}
