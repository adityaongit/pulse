"use client"

import * as React from "react"
import { HeartPulse, Timer, TriangleAlert } from "lucide-react"
import { useRouter } from "next/navigation"
import { zonesOf } from "@/core/engine/strain"
import { activityType } from "@/lib/activityTypes"
import { DATA_COLORS, ZONE_COLOR } from "@/lib/bands"
import { formatValue, MISSING } from "@/lib/format"
import { haptic } from "@/lib/haptics"
import { activityView, strainWord, zonePosition } from "@/lib/live/activityView"
import { clockDuration } from "@/lib/live/breath"
import { alertBand } from "@/lib/live/hrAlert"
import { setRecording, updateRecording, useAlertCue, useRecording } from "@/lib/live/recorder"
import { elapsedMs, MIN_WORKOUT_S, pause, resume, type LiveSetup, type Recording } from "@/lib/live/recording"
import { FRESH_MS, useStrap } from "@/lib/live/strap"
import { activityHref } from "@/lib/url"
import { cn } from "@/lib/utils"
import { saveWorkout } from "@/server/actions/workouts"
import { useWakeLock } from "@/hooks/use-wake-lock"
import { ZoneBars, type ZoneRow } from "@/components/charts/ZoneBars"
import { ACTIVITY_ICON } from "@/components/metrics/activityIcon"
import { ScoreDial } from "@/components/metrics/ScoreDial"
import { LABEL, ValueUnit } from "@/components/metrics/primitives"
import { ConfirmDialog } from "@/components/shells/ConfirmDialog"
import { DetailShell } from "@/components/shells/DetailShell"
import { EmptyState } from "@/components/shells/EmptyState"
import { SectionShell } from "@/components/shells/SectionShell"
import { Button } from "@/components/ui/button"
import { StrapControl } from "../../activity/StrapControl"
import { LiveSkeleton } from "./LiveSkeleton"

const SCORED_LATER = "Your band’s heart rate scores the activity after the next sync."

const INFO = {
  title: "Recording an activity",
  body: (
    <>
      <p>The timer runs in this browser. It survives a reload, a closed tab and other screens, and only Finish or Discard ends it. The screen stays on while this page is open.</p>
      <p>A strap’s heart rate is shown here only and is not saved. {SCORED_LATER}</p>
    </>
  ),
}

/** Now, ticking every second while `on`. */
function useSecond(on: boolean) {
  const [now, setNow] = React.useState(() => Date.now())
  React.useEffect(() => {
    if (!on) return
    const tick = () => setNow(Date.now())
    const timer = setInterval(tick, 1000)
    // A hidden tab's timers are slowed: catch up on return.
    document.addEventListener("visibilitychange", tick)
    return () => {
      clearInterval(timer)
      document.removeEventListener("visibilitychange", tick)
    }
  }, [on])
  return now
}

export function LiveActivity({ setup }: { setup: LiveSetup }) {
  const rec = useRecording()
  const [saved, setSaved] = React.useState(false)
  // The numbers' starting point is kept with the recording: read again after a sync, the day would count twice.
  const needsSetup = !!rec && !rec.setup
  React.useEffect(() => {
    if (needsSetup) updateRecording((r) => ({ ...r, setup }))
  }, [needsSetup, setup])

  if (rec === undefined || saved) return <DetailShell loading title="Activity" backHref="/" primary={<LiveSkeleton />} />
  if (rec === null)
    return <DetailShell title="Activity" backHref="/" info={INFO} primary={<EmptyState icon={Timer} body="No activity is being recorded." action={{ label: "Start activity", sheet: "start-activity" }} />} />
  return <Running rec={rec} setup={rec.setup ?? setup} onSaved={() => setSaved(true)} />
}

function Running({ rec, setup, onSaved }: { rec: Recording; setup: LiveSetup; onSaved: () => void }) {
  const router = useRouter()
  const paused = rec.runAt === null
  const now = useSecond(true)
  const strap = useStrap()
  const cue = useAlertCue()
  const [ask, setAsk] = React.useState<"finish" | "discard" | null>(null)
  useWakeLock(!paused)

  const type = activityType(rec.type)
  const name = type?.label ?? "Activity"
  const Icon = ACTIVITY_ICON[type?.kind ?? "workout"]
  // A reading or a resume can be newer than the last tick; the clock never runs behind it.
  const elapsed = elapsedMs(rec, Math.max(now, rec.runAt ?? 0))
  // ponytail: worked out again from every reading each time one arrives; keep a running total if hours of it ever lag.
  const view = React.useMemo(() => (rec.samples.length ? activityView(rec.samples, setup) : null), [rec.samples, setup])
  const connected = strap.status === "live" || strap.status === "lost"
  const bpm = strap.status === "live" && strap.at !== null && now - strap.at < FRESH_MS ? strap.bpm : null
  const tooShort = elapsed < MIN_WORKOUT_S * 1000

  const toggle = () => {
    haptic()
    updateRecording((r) => (r.runAt === null ? resume(r, Date.now()) : pause(r, Date.now())))
  }
  const discard = () => {
    setRecording(null)
    router.replace("/")
  }
  const finish = async () => {
    const at = Date.now()
    const done = pause(rec, at)
    // Stopped and stored before the save: if that fails, nothing is lost and Finish tries the same times again.
    setRecording(done)
    const r = await saveWorkout({ type: rec.type, start: Math.floor(done.startedAt / 1000), end: Math.floor((done.endedAt ?? at) / 1000) }).catch(() => null)
    if (!r) return "Could not save the workout. The recording is kept: check your connection and try again."
    if (!r.ok) return `${r.error}. The recording is kept until you finish or discard it.`
    haptic()
    onSaved()
    setRecording(null)
    router.replace(activityHref(r.data.id))
  }

  return (
    <>
      <DetailShell
        title={name}
        titleIcon={<Icon />}
        backHref="/"
        info={INFO}
        hero={
          <div className="flex w-full flex-col items-center gap-6">
            <div className="text-center">
              <p role="timer" aria-label={`Active time ${clockDuration(elapsed)}`} className={cn("font-numeric text-[64px] leading-none font-bold tabular-nums", paused && "text-warning-text")}>
                {clockDuration(elapsed)}
              </p>
              <p role="status" className={cn(LABEL, "mt-2 uppercase", paused ? "text-warning-text" : "text-muted-foreground")}>
                {paused ? "Paused" : "Recording"}
              </p>
            </div>
            {view && <Strain view={view} setup={setup} showTarget={rec.showTarget} />}
          </div>
        }
        summary={
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Button size="sheet" variant={paused ? "default" : "secondary"} onClick={toggle} className="px-3">
                {paused ? "Resume" : "Pause"}
              </Button>
              <Button size="sheet" variant={paused ? "secondary" : "default"} onClick={() => setAsk("finish")} className="px-3">
                Finish
              </Button>
            </div>
            {/* Always mounted, so a screen reader hears the alert when it comes. */}
            <div role="status">
              {cue && rec.alertZone && !paused && (
                <p className="flex items-center gap-3 rounded-xl bg-warning/15 px-4 py-3 text-[15px] leading-[22px] font-semibold text-warning-text">
                  <TriangleAlert aria-hidden strokeWidth={1.75} className="size-5 shrink-0" />
                  {cue === "above" ? "Above" : "Below"} Zone {rec.alertZone} ({band(rec.alertZone, setup)}): {cue === "above" ? "ease off" : "pick it up"}
                </p>
              )}
            </div>
            <SectionShell variant="card" title="Heart rate" icon={<HeartPulse />} info={false}>
              {connected && (
                <div className="mb-4 space-y-4">
                  <p aria-label={bpm === null ? "No heart rate yet" : `${bpm} beats per minute`}>
                    <ValueUnit value={bpm === null ? MISSING : String(bpm)} unit="bpm" className="font-numeric text-[40px] leading-[44px] font-bold tabular-nums" />
                  </p>
                  <ZoneBar bpm={bpm} setup={setup} />
                </div>
              )}
              <StrapControl without={connected ? "" : `The timer works without one. ${SCORED_LATER}`} />
              {connected && <p className="mt-2 text-[13px] leading-[18px] text-pretty text-muted-foreground">Shown live only, not saved. {SCORED_LATER}</p>}
            </SectionShell>
          </div>
        }
        secondary={
          view
            ? [
                <SectionShell key="stats" variant="card" title="So far" info={false} className="xl:self-start">
                  <dl className="grid grid-cols-3 divide-x divide-border">
                    {(
                      [
                        ["Avg HR", view.avgHr, "bpm"],
                        ["Max HR", view.maxHr, "bpm"],
                        ["Calories", view.kcal, "kcal"],
                      ] as const
                    ).map(([label, value, unit]) => (
                      <div key={label} className="px-3 first:pl-0">
                        <dt className={cn(LABEL, "text-muted-foreground uppercase")}>{label}</dt>
                        <dd className="mt-2">
                          <ValueUnit value={value === null ? MISSING : formatValue("grouped", value)} unit={unit} className="font-numeric text-2xl leading-7 font-bold tabular-nums" />
                        </dd>
                      </div>
                    ))}
                  </dl>
                  <p className="mt-3 text-[13px] leading-[18px] text-pretty text-muted-foreground">
                    {view.kcal === null ? "Calories need your weight: log it in the Journal." : "Calories are an estimate from heart rate, age, weight and sex."}
                  </p>
                </SectionShell>,
                <SectionShell key="zones" variant="card" title="Time in zones" info={false}>
                  <ZoneBars variant="rows" data={{ value: zoneRows(setup, view.zoneSeconds), reason: null, provisional: true }} />
                </SectionShell>,
              ]
            : undefined
        }
        footer={
          <Button variant="ghost" size="touch" className="self-center text-recovery-red-text" onClick={() => setAsk("discard")}>
            Discard
          </Button>
        }
      />
      {tooShort ? (
        <ConfirmDialog
          open={ask === "finish"}
          onOpenChange={() => setAsk(null)}
          title="Too short to save"
          body="An activity needs at least 2 minutes to be saved. Keep recording, or discard this one."
          confirm="Discard"
          danger
          onConfirm={discard}
        />
      ) : (
        <ConfirmDialog open={ask === "finish"} onOpenChange={() => setAsk(null)} title="Finish activity?" body="Save this activity and stop recording." confirm="Finish activity" pending="Finishing…" onConfirm={finish} />
      )}
      <ConfirmDialog
        open={ask === "discard"}
        onOpenChange={() => setAsk(null)}
        title="Discard activity?"
        body="This deletes the recording. It can’t be undone."
        confirm="Discard"
        danger
        onConfirm={discard}
      />
    </>
  )
}

/** The activity's own Strain on the dial; under it, where the day stands with it added. */
function Strain({ view, setup, showTarget }: { view: ReturnType<typeof activityView>; setup: LiveSetup; showTarget: boolean }) {
  // Without the day's stored Strain there is no day total to compare: only the activity's own.
  const target = showTarget && setup.base ? setup.target : null
  return (
    <div className="flex flex-col items-center gap-3">
      <ScoreDial variant="strain" size="lg" value={view.activityStrain} label="Activity strain" />
      <p className="text-[15px] leading-5 font-semibold">{strainWord(view.activityStrain, view.dayNow, target)}</p>
      {setup.base && (
        <p className="text-[13px] leading-[18px] text-muted-foreground tabular-nums">
          Day strain {formatValue("pct", view.dayNow)}
          {target && ` · target ${formatValue("int", target[0])}–${formatValue("pct", target[1])}`}
        </p>
      )}
    </div>
  )
}

const band = (zone: number, { maxHr, zones }: LiveSetup) => {
  const { low, high } = alertBand(zone, maxHr, zones)
  return `${low}–${high} bpm`
}

function zoneRows({ maxHr, zones }: LiveSetup, seconds: number[]): ZoneRow[] {
  const { lowest } = zonesOf(maxHr, zones)
  return seconds.map((s, k) => ({ zone: k, label: `Zone ${k}`, min: k === 0 ? 0 : lowest[k - 1], max: k === 5 ? null : lowest[k] - 1, seconds: s }))
}

/** Zones 0–5 as one bar, the current one lit, with a mark where the heart rate is in it. */
function ZoneBar({ bpm, setup }: { bpm: number | null; setup: LiveSetup }) {
  const at = bpm === null ? null : zonePosition(bpm, setup.maxHr, setup.zones)
  return (
    <div role="img" aria-label={at ? `Heart rate in zone ${at.zone}` : "No heart rate yet"}>
      <div className="flex gap-1">
        {[0, 1, 2, 3, 4, 5].map((z) => (
          <span key={z} className={cn("relative h-3 flex-1 rounded-[3px] transition-opacity", ZONE_COLOR[z] ? DATA_COLORS[ZONE_COLOR[z]].bg : "bg-foreground", at?.zone !== z && "opacity-25")}>
            {at?.zone === z && <span className="absolute -inset-y-1 w-1 -translate-x-1/2 rounded-full bg-foreground ring-2 ring-background" style={{ left: `${at.at * 100}%` }} />}
          </span>
        ))}
      </div>
      <div aria-hidden className="mt-2 flex gap-1">
        {[0, 1, 2, 3, 4, 5].map((z) => (
          <span key={z} className={cn("flex-1 text-center font-numeric text-xs leading-4 font-bold", at?.zone === z ? "text-foreground" : "text-muted-foreground")}>
            {z}
          </span>
        ))}
      </div>
    </div>
  )
}
