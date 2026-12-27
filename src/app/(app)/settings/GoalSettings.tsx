"use client"

import * as React from "react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { durationWords } from "@/lib/format"
import type { ActionResult } from "@/server/actions/journal"
import { saveHrZonesAction, saveSleepGoalAction } from "@/server/actions/profile"
import type { SettingsVM } from "@/server/queries/types"
import { SectionShell } from "@/components/shells/SectionShell"
import { Button } from "@/components/ui/button"

const BODY = "max-w-[65ch] text-[13px] leading-[18px] text-pretty text-muted-foreground"
const ROW = "flex min-h-13 items-center justify-between gap-3 py-2 text-[15px] leading-[22px]"
const FIELD =
  "h-11 w-full min-w-0 rounded-xl bg-field px-2 text-center text-[17px] tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-foreground/70 aria-invalid:ring-2 aria-invalid:ring-recovery-red-text"
const words = (hours: number) => durationWords(Math.round(hours * 60))

/** Runs a save, showing its error under the fields and a toast when it worked. */
function useSave(done: string) {
  const [error, setError] = React.useState<string | null>(null)
  const [pending, start] = React.useTransition()
  const save = (run: () => Promise<ActionResult>) =>
    start(async () => {
      const r = await run().catch(() => ({ ok: false as const, error: "Couldn’t save. Try again." }))
      setError(r.ok ? null : r.error)
      if (r.ok) toast.success(done)
    })
  return { error, pending, save }
}

function Segments<T extends string>({ name, label, value, options, onChange }: { name: string; label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <fieldset className="mt-1">
      <legend className="sr-only">{label}</legend>
      <div className="grid grid-cols-2 gap-1 rounded-[14px] bg-field p-1">
        {options.map((o) => (
          <label key={o.value} className="relative">
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} className="peer sr-only" />
            <span className="flex h-11 cursor-pointer items-center justify-center rounded-[10px] text-[15px] font-semibold text-foreground-secondary transition-[background-color,color,scale] duration-150 ease-standard select-none active:scale-[0.96] peer-checked:bg-foreground peer-checked:text-background peer-focus-visible:ring-2 peer-focus-visible:ring-foreground/70">
              {o.label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function FieldError({ children }: { children: string | null }) {
  return children && <p role="alert" className="mt-2 text-[13px] leading-[18px] font-medium text-recovery-red-text">{children}</p>
}

/** The sleep goal: by hand, or automatic from the nights before your best Recovery mornings. */
export function SleepGoalCard({ goal }: { goal: SettingsVM["sleepGoal"] }) {
  const [method, setMethod] = React.useState(goal.method)
  const { error, pending, save } = useSave("Sleep goal saved. Scores are being recomputed.")
  const est = goal.estimate
  const pick = (m: typeof method) => {
    setMethod(m)
    if (m === "automatic") save(() => saveSleepGoalAction({ hours: est?.hours ?? goal.hours, method: m }))
  }
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    save(() => saveSleepGoalAction({ hours: Number(f.get("h")) + Number(f.get("m")) / 60, method: "manual" }))
  }
  return (
    <SectionShell variant="card" level={2} title="Sleep goal">
      <p className={BODY}>What Sleep Performance, Sleep Need, Sleep Debt and Energy Bank aim at. Changing it rescores your history.</p>
      <p className={ROW}>
        Goal <span className="text-foreground-secondary tabular-nums">{words(goal.hours)}</span>
      </p>
      <Segments
        name="sleep-goal-method"
        label="How the goal is set"
        value={method}
        options={[
          { value: "automatic", label: "Automatic" },
          { value: "manual", label: "Manual" },
        ]}
        onChange={pick}
      />
      {method === "manual" ? (
        <form key={goal.hours} onSubmit={submit} className="mt-3 flex items-center gap-2">
          <input name="h" type="number" inputMode="numeric" min={4} max={12} required defaultValue={Math.trunc(goal.hours)} aria-label="Sleep goal hours" aria-invalid={!!error || undefined} className={cn(FIELD, "w-17")} />
          <span className="text-[13px] text-muted-foreground">h</span>
          <input name="m" type="number" inputMode="numeric" min={0} max={59} required defaultValue={Math.round((goal.hours % 1) * 60)} aria-label="Sleep goal minutes" aria-invalid={!!error || undefined} className={cn(FIELD, "w-17")} />
          <span className="text-[13px] text-muted-foreground">min</span>
          <Button type="submit" size="touch" disabled={pending} className="ml-auto" aria-label="Save sleep goal">
            Save
          </Button>
        </form>
      ) : (
        <p className={cn(BODY, "mt-3")}>
          {!est
            ? "Not enough nights yet. Until then, the goal stays as it is."
            : est.status === "insufficient"
              ? `Early estimate: ${words(est.hours)}, from the nights before your best Recovery mornings.`
              : `The average sleep before your ${Math.trunc(est.nights * 0.15)} best Recovery mornings of the last ${est.nights}: ${words(est.hours)}.`}
        </p>
      )}
      {method === "automatic" && est && Math.abs(est.hours - goal.hours) > 1e-9 && (
        <Button size="touch" disabled={pending} className="mt-3" onClick={() => save(() => saveSleepGoalAction({ hours: est.hours, method: "automatic" }))}>
          Use {words(est.hours)}
        </Button>
      )}
      <FieldError>{error}</FieldError>
    </SectionShell>
  )
}

/** Heart-rate zones: 50 to 90 % of max heart rate, or the person's own starts in bpm. */
export function HeartRateZonesCard({ zones }: { zones: SettingsVM["zones"] }) {
  const { own, auto, maxHr } = zones
  const [method, setMethod] = React.useState<"automatic" | "own">(own ? "own" : "automatic")
  const { error, pending, save } = useSave("Zones saved. Scores are being recomputed.")
  const pick = (m: typeof method) => {
    setMethod(m)
    if (m === "automatic" && own) save(() => saveHrZonesAction(null))
  }
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const typed = new FormData(e.currentTarget).getAll("zone").map(Number)
    save(() => saveHrZonesAction(typed))
  }
  const start = own ?? auto
  return (
    <SectionShell variant="card" level={2} title="Heart-rate zones">
      <p className={cn(BODY, "mb-3")}>Strain counts the time in each zone. Changing them rescores your history.</p>
      <Segments
        name="zone-method"
        label="How zones are set"
        value={method}
        options={[
          { value: "automatic", label: "Automatic" },
          { value: "own", label: "My own" },
        ]}
        onChange={pick}
      />
      {method === "own" ? (
        <form key={start.join()} onSubmit={submit} className="mt-3">
          <div className="grid grid-cols-5 gap-2">
            {start.map((v, i) => (
              <label key={i} className="min-w-0 space-y-1 text-center text-[13px] leading-[18px] text-muted-foreground">
                Zone {i + 1}
                <input name="zone" type="number" inputMode="numeric" min={40} max={239} required defaultValue={v} aria-label={`Zone ${i + 1} starts at, bpm`} aria-invalid={!!error || undefined} className={cn(FIELD, "text-foreground")} />
              </label>
            ))}
          </div>
          <div className="mt-3 flex items-center justify-between gap-3">
            <p className={BODY}>Where each zone starts, in bpm. Zone 5 runs to your max heart rate ({maxHr} bpm).</p>
            <Button type="submit" size="touch" disabled={pending} aria-label="Save heart-rate zones">
              Save
            </Button>
          </div>
        </form>
      ) : (
        <dl className="mt-1 divide-y divide-border">
          {auto.map((from, i) => (
            <div key={i} className={ROW}>
              <dt>Zone {i + 1}</dt>
              <dd className="text-foreground-secondary tabular-nums">
                {from} - {i < 4 ? auto[i + 1] - 1 : maxHr} bpm
              </dd>
            </div>
          ))}
        </dl>
      )}
      <FieldError>{error}</FieldError>
    </SectionShell>
  )
}
