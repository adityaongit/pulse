"use client"

// Breathe (Pulse Mobile's BreatheScreen): pick a pace and 1, 3 or 5 minutes, then follow the circle. The label, the
// count and the vibration cues all read one start time (src/lib/live/breath.ts). A strap adds the heart rate at the
// start and the end; without one it is a plain pacer. Mobile's HRV before and after is left out.
import * as React from "react"
import { Check, HeartPulse, TriangleAlert, Wind } from "lucide-react"
import { RadioGroup } from "radix-ui"
import { toast } from "sonner"
import { dayLabel, MISSING } from "@/lib/format"
import { clockDuration, CUE, DURATIONS, MIN_SESSION_MS, phaseAt, planSession, protocolById, PROTOCOLS, secondsLeft, stageLabel, type BreathProtocol, type BreathProtocolId } from "@/lib/live/breath"
import { onBeat, useStrap } from "@/lib/live/strap"
import { localDay } from "@/lib/time"
import { cn } from "@/lib/utils"
import { saveBreatheSession } from "@/server/actions/breathe"
import type { BreatheSession } from "@/server/breathe"
import { useReducedMotion } from "@/hooks/use-reduced-motion"
import { useWakeLock } from "@/hooks/use-wake-lock"
import { CAPTION, LABEL, ValueUnit } from "@/components/metrics/primitives"
import { DetailShell } from "@/components/shells/DetailShell"
import { SectionShell } from "@/components/shells/SectionShell"
import { useClock, useShellCalendar } from "@/components/shells/ShellStatus"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { StrapControl } from "../activity/StrapControl"

/** A stage reached this late (the tab was in the background) changes the label but does not vibrate. */
const LATE_CUE_MS = 400
/** Heart rate at the start and the end are means over this much, so one beat does not decide them. */
const HR_EDGE_MS = 20_000
/** The circle's smallest size as a share of its largest (empty lungs). */
const MIN_SCALE = 0.42
const CUES_KEY = "pulse-breathe-cues"

const ROW_TITLE = "text-[15px] leading-5 font-semibold"
const NUM = "font-numeric font-bold tabular-nums"

const INFO = {
  title: "About Breathe",
  body: (
    <>
      <p>Paced breathing with a circle to follow. On a phone that vibrates: one light pulse as you breathe in, two as you breathe out, none on a hold.</p>
      <p>With a heart-rate strap connected, Pulse shows your heart rate at the start and the end. Sessions are kept with your account, and no score uses them.</p>
    </>
  ),
}

type Run = { protocol: BreathProtocol; start: number; plannedMs: number }
type Clock = { run: number; stage: number; secs: number; leftMs: number }

/**
 * The session's clock: wakes at each stage switch and each whole second, vibrates at the switches, and calls `onEnd` when
 * the planned time is up.
 */
function useBreathClock(run: Run | null, cues: boolean, onEnd: (end: number) => void): Clock | null {
  const [state, setState] = React.useState<Clock | null>(null)
  const latest = React.useRef({ cues, onEnd })
  React.useEffect(() => {
    latest.current = { cues, onEnd }
  })
  React.useEffect(() => {
    if (!run) return
    const { stages } = run.protocol
    let timer: ReturnType<typeof setTimeout>
    let seen = -1
    const step = () => {
      const t = Date.now() - run.start
      if (t >= run.plannedMs) return latest.current.onEnd(run.start + run.plannedMs)
      const p = phaseAt(stages, t)
      if (p.start !== seen) {
        seen = p.start
        const cue = CUE[stages[p.stage].phase]
        if (cue && latest.current.cues && t - p.start < LATE_CUE_MS) navigator.vibrate?.([...cue])
      }
      const secs = secondsLeft(p, t)
      const left = Math.ceil((run.plannedMs - t) / 1000)
      setState({ run: run.start, stage: p.stage, secs, leftMs: left * 1000 })
      // The next moment anything on screen changes: a count ticking, or the stage ending.
      const next = Math.min(p.end - (secs - 1) * 1000, run.plannedMs - (left - 1) * 1000)
      timer = setTimeout(step, Math.max(1, next - t + 1))
    }
    timer = setTimeout(step, 0)
    return () => clearTimeout(timer)
  }, [run])
  // A new run shows nothing until its first step, never the last run's count.
  return run && state?.run === run.start ? state : null
}

const noSubscribe = () => () => {}
/** Touch devices with the Vibration API; desktop browsers have it too, with nothing to vibrate. */
const canVibrate = () => typeof navigator.vibrate === "function" && matchMedia("(pointer: coarse)").matches
function savedCues() {
  try {
    return localStorage.getItem(CUES_KEY) !== "off"
  } catch {
    return true
  }
}

const mean = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null)

export function Breathe({ log }: { log: BreatheSession[] }) {
  const strap = useStrap()
  const vibrates = React.useSyncExternalStore(noSubscribe, canVibrate, () => false)
  const [cuesPick, setCuesPick] = React.useState<boolean | null>(null)
  const cues = vibrates && (cuesPick ?? savedCues())
  const [pick, setPick] = React.useState<{ id: BreathProtocolId; minutes: number }>({ id: "resonance", minutes: 3 })
  const [run, setRun] = React.useState<Run | null>(null)
  const [result, setResult] = React.useState<BreatheSession | null>(null)
  const active = React.useRef<Run | null>(null)
  const beats = React.useRef<{ t: number; bpm: number }[]>([])
  const protocol = protocolById(pick.id)!
  const plan = planSession(protocol.stages, pick.minutes)
  useWakeLock(run !== null)

  React.useEffect(() => onBeat((bpm, t) => void (active.current && beats.current.push({ t, bpm }))), [])

  /** Ends the session at `end` and keeps it when it was long enough. Safe to call twice. */
  const finish = React.useCallback((end: number) => {
    const r = active.current
    if (!r) return
    active.current = null
    const ms = Math.min(end - r.start, r.plannedMs)
    const edge = Math.min(HR_EDGE_MS, ms / 2)
    const hr = (from: number, to: number) => mean(beats.current.filter((b) => b.t >= from && b.t < to).map((b) => b.bpm))
    const done: BreatheSession = { at: r.start, protocol: r.protocol.id, ms, completed: ms >= r.plannedMs, hrStart: hr(r.start, r.start + edge), hrEnd: hr(end - edge, end) }
    setRun(null)
    setResult(done)
    if (ms < MIN_SESSION_MS) return
    saveBreatheSession(done)
      .then((res) => res.ok || toast.error(res.error))
      .catch(() => toast.error("Couldn’t save the session. Check your connection."))
  }, [])
  // Leaving mid-session keeps what was done.
  React.useEffect(() => () => finish(Date.now()), [finish])

  const now = useBreathClock(run, cues, finish)
  const start = (at: number) => {
    beats.current = []
    const r = { protocol, start: at, plannedMs: plan.durationMs }
    active.current = r
    setResult(null)
    setRun(r)
  }

  const stage = run && now ? run.protocol.stages[now.stage] : null
  const hero = (
    <div className="flex w-full flex-col items-center gap-4">
      <Circle level={stage?.level ?? 0} ms={stage?.ms ?? 800}>
        {stage && now ? (
          <>
            {/* Announced on each stage switch only: the count is hidden from screen readers. */}
            <p role="status" className="text-base leading-[21px] font-semibold">
              {stageLabel(stage)}
            </p>
            <p aria-hidden className={cn(NUM, "text-[48px] leading-[54px] text-stress-low-text")}>
              {now.secs}
            </p>
          </>
        ) : (
          <Wind aria-hidden strokeWidth={1.75} className="mx-auto size-9 text-stress-low-text" />
        )}
      </Circle>
      {run && now ? (
        <div className="text-center">
          <p className={cn(NUM, "text-[28px] leading-8")}>
            {clockDuration(now.leftMs)} <span className="text-[15px] font-semibold text-muted-foreground">left</span>
          </p>
          <p className="mt-0.5 text-[15px] leading-[22px] text-foreground-secondary">{run.protocol.title}</p>
        </div>
      ) : (
        <div className="w-full max-w-80 text-center">
          <h2 className="text-[22px] leading-7 font-semibold">{protocol.title}</h2>
          <dl className="mt-3 grid grid-cols-2 gap-3">
            {[
              ["Length", clockDuration(plan.durationMs)],
              ["Breaths", String(plan.cycles)],
            ].map(([label, value]) => (
              <div key={label} className="flex flex-col-reverse gap-1">
                <dt className={cn(LABEL, "text-foreground-secondary")}>{label}</dt>
                <dd className={cn(NUM, "text-[26px] leading-[30px]")}>{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </div>
  )

  const connected = strap.status === "live" || strap.status === "lost"
  const heartRate = (
    <SectionShell variant="card" title="Heart rate" icon={<HeartPulse />} info={false}>
      {connected && (
        <p className="mb-3" aria-label={strap.status === "live" && strap.bpm !== null ? `${strap.bpm} beats per minute` : "No heart rate yet"}>
          <ValueUnit value={strap.status === "live" && strap.bpm !== null ? String(strap.bpm) : MISSING} unit="bpm" className={cn(NUM, "text-[40px] leading-[44px]")} />
        </p>
      )}
      <StrapControl without={connected ? "" : "Breathe works without one."} />
    </SectionShell>
  )

  return (
    <DetailShell
      title="Breathe"
      backHref="/health/stress"
      info={INFO}
      hero={hero}
      summary={
        run ? (
          <div className="space-y-4">
            {/* The button pressed to get here is gone: keyboard focus moves to the one in its place. */}
            <Button autoFocus size="sheet" variant="secondary" onClick={() => finish(Date.now())}>
              End session
            </Button>
            {heartRate}
          </div>
        ) : result ? (
          <div className="space-y-4">
            <Summary s={result} />
            <Button autoFocus size="sheet" onClick={() => start(Date.now())}>
              Go again
            </Button>
            <Button size="sheet" variant="outline-pill" onClick={() => setResult(null)}>
              Change pace
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            <SectionShell variant="card" title="Pace" info={{ title: `About ${protocol.title}`, body: protocol.edu }}>
              <RadioGroup.Root aria-label="Pace" value={pick.id} onValueChange={(id) => setPick({ ...pick, id: id as BreathProtocolId })} className="divide-y divide-border">
                {PROTOCOLS.map((p) => (
                  <RadioGroup.Item
                    key={p.id}
                    value={p.id}
                    aria-label={`${p.title}, ${p.subtitle}`}
                    className="group flex min-h-14 w-full items-center gap-3 py-2 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <span className="min-w-0 flex-1">
                      <span className={cn(LABEL, "block")}>{p.title}</span>
                      <span className={cn(CAPTION, "mt-0.5 block")}>{p.subtitle}</span>
                    </span>
                    <Check aria-hidden strokeWidth={2.5} className="size-5 shrink-0 opacity-0 group-data-[state=checked]:opacity-100" />
                  </RadioGroup.Item>
                ))}
              </RadioGroup.Root>
              {protocol.caution && (
                <p className="mt-3 flex items-center gap-3 rounded-lg bg-warning/10 px-3 py-2.5 text-[13px] leading-[18px] font-medium text-warning-text">
                  <TriangleAlert aria-hidden strokeWidth={1.75} className="size-[18px] shrink-0" />
                  {protocol.caution}
                </p>
              )}
              <p id="breathe-length" className={cn(LABEL, "mt-5 mb-2")}>
                Length
              </p>
              <ToggleGroup type="single" aria-labelledby="breathe-length" value={String(pick.minutes)} onValueChange={(v) => v && setPick({ ...pick, minutes: Number(v) })} spacing={1} className="w-full">
                {DURATIONS.map((m) => (
                  <ToggleGroupItem
                    key={m}
                    value={String(m)}
                    aria-label={m === 1 ? "1 minute" : `${m} minutes`}
                    className="h-11 flex-1 rounded-lg bg-secondary text-[13px] font-bold data-[state=on]:bg-foreground data-[state=on]:text-background"
                  >
                    {m} min
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              {vibrates && (
                <div className="mt-4 flex min-h-14 items-center gap-3">
                  <label htmlFor="breathe-cues" className="min-w-0 flex-1">
                    <span className={cn(ROW_TITLE, "block")}>Haptic cues</span>
                    <span className={cn(CAPTION, "mt-0.5 block")}>One pulse to breathe in, two to breathe out</span>
                  </label>
                  <Switch
                    id="breathe-cues"
                    checked={cues}
                    onCheckedChange={(on) => {
                      setCuesPick(on)
                      try {
                        localStorage.setItem(CUES_KEY, on ? "on" : "off")
                      } catch {
                        // Storage is blocked: not remembered.
                      }
                    }}
                  />
                </div>
              )}
            </SectionShell>
            <Button size="sheet" onClick={() => start(Date.now())}>
              Start
            </Button>
            {heartRate}
          </div>
        )
      }
      secondary={
        !run && log.length > 0
          ? [
              <SectionShell key="recent" variant="card" title="Recent sessions" info={false} className="xl:col-span-2">
                <ul className="divide-y divide-border">
                  {log.slice(0, 5).map((s) => (
                    <Recent key={s.at} s={s} />
                  ))}
                </ul>
              </SectionShell>,
            ]
          : undefined
      }
    />
  )
}

/** Fills as you breathe in, holds, empties as you breathe out. Reduced motion: each stage's size is held from its start. */
function Circle({ level, ms, children }: { level: number; ms: number; children: React.ReactNode }) {
  const reduced = useReducedMotion()
  const scale = MIN_SCALE + (1 - MIN_SCALE) * level
  // The curve of a sine in and out, the way a breath fills and empties.
  const transition = reduced ? "none" : `transform ${ms}ms cubic-bezier(0.37, 0, 0.63, 1)`
  return (
    <div className="relative my-4 grid size-54 place-items-center">
      {/* The full breath's outline, so the circle shows where it is filling to. */}
      <span aria-hidden className="absolute inset-0 rounded-full border-[1.5px] border-stress-low/30" />
      <span aria-hidden className="absolute inset-0 rounded-full bg-stress-low/10" style={{ transform: `scale(${scale * 1.14})`, transition }} />
      <span aria-hidden data-testid="breath" className="absolute inset-0 rounded-full border-2 border-stress-low/85 bg-stress-low/25" style={{ transform: `scale(${scale})`, transition }} />
      <div className="relative max-w-36 text-center">{children}</div>
    </div>
  )
}

const change = ({ hrStart, hrEnd }: BreatheSession) => {
  if (hrStart === null || hrEnd === null) return null
  const d = hrEnd - hrStart
  return d === 0 ? "Unchanged" : `${d < 0 ? "Down" : "Up"} ${Math.abs(d)} bpm`
}

/** The end of a session: how long, and heart rate from start to end. Without a strap that row is left out. */
function Summary({ s }: { s: BreatheSession }) {
  const title = protocolById(s.protocol)!.title
  return (
    <SectionShell variant="card" title={s.completed ? "Session complete" : "Session ended"} info={false}>
      <dl className="divide-y divide-border">
        <Row label="Time" value={clockDuration(s.ms)} note={`${title}, ${s.completed ? "complete" : "ended early"}`} />
        {(s.hrStart !== null || s.hrEnd !== null) && <Row label="Heart rate" value={`${s.hrStart ?? MISSING} → ${s.hrEnd ?? MISSING}`} unit="bpm" note={change(s)} />}
      </dl>
      {s.ms < MIN_SESSION_MS && <p className={cn(CAPTION, "mt-2")}>Under 30 seconds, so it isn’t kept.</p>}
    </SectionShell>
  )
}

function Row({ label, value, unit, note }: { label: string; value: string; unit?: string; note: string | null }) {
  return (
    <div className="flex items-center gap-3 py-2.5">
      <dt className="min-w-0 flex-1">
        <span className={cn(ROW_TITLE, "block")}>{label}</span>
        {note && <span className={cn(CAPTION, "mt-0.5 block")}>{note}</span>}
      </dt>
      <dd>
        <ValueUnit value={value} unit={unit} className={cn(NUM, "text-xl leading-6")} />
      </dd>
    </div>
  )
}

function Recent({ s }: { s: BreatheSession }) {
  const clock = useClock()
  const { today, timeZone } = useShellCalendar()
  const day = dayLabel(localDay(Math.floor(s.at / 1000), timeZone ?? "UTC"), today)
  return (
    <li className="flex min-h-14 items-center gap-3 py-2.5">
      <span className="min-w-0 flex-1">
        <span className={cn(ROW_TITLE, "block")}>{protocolById(s.protocol)!.title}</span>
        <span className={cn(CAPTION, "mt-0.5 block tabular-nums")}>
          {day}, {clock(s.at)} · {clockDuration(s.ms)}
        </span>
      </span>
      <span className={cn(CAPTION, "shrink-0")}>{change(s) ?? (s.completed ? "Complete" : "Ended early")}</span>
    </li>
  )
}
