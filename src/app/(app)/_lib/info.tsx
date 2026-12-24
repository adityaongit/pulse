// Info-sheet copy for the half-A screens (spec §7.2, §7.3, §7.5, §7.15). Final copy: do not reword. The three score sheets
// end with SOURCE_NOTE (user, 2026-10-04).
import type { InfoContent } from "@/components/shells/InfoButton"

function Rows({ rows }: { rows: [swatch: string | null, text: string][] }) {
  return (
    <ul className="space-y-2">
      {rows.map(([swatch, text]) => (
        <li key={text} className="flex items-baseline gap-2.5">
          {swatch && <span aria-hidden className={`size-2.5 shrink-0 translate-y-px rounded-sm ${swatch}`} />}
          <span>{text}</span>
        </li>
      ))}
    </ul>
  )
}

/** Under each score's explainer: these are Pulse's own scores, not the reference app's (brand guidelines audit). */
const SOURCE_NOTE = <p className="text-[13px] leading-[18px] text-muted-foreground">Pulse scores, computed from your Fitbit data.</p>

export const RECOVERY_INFO: InfoContent = {
  title: "How Recovery works",
  body: (
    <>
      <p>Recovery shows how ready your body is to take on strain, from 1 to 100%. Pulse scores it each morning from last night’s heart rate variability (40%), resting heart rate (30%) and Sleep Performance (30%), the first two against your last 60 days. Breathing faster than usual, or running warm, lowers it.</p>
      <Rows
        rows={[
          ["bg-recovery-green", "Green, 67-100%: your body is primed for strain."],
          ["bg-recovery-yellow", "Yellow, 34-66%: you are maintaining; moderate strain fits."],
          ["bg-recovery-red", "Red, 1-33%: your body needs rest."],
        ]}
      />
      <p>Recovery shows from your second night and stays provisional until your data spans 60 days. A night without HRV, heart rate or processed sleep gets no score rather than a guess.</p>
      {SOURCE_NOTE}
    </>
  ),
}

export const STRAIN_INFO: InfoContent = {
  title: "How Strain works",
  body: (
    <>
      <p>Strain is the load of your day as a percent: 0 to 100 on most days, above 100 on a very big day. It builds from the time you spend in higher heart-rate zones and the steps you take while awake, and each point is harder to earn than the last.</p>
      <Rows
        rows={[
          [null, "Light: up to 40%"],
          [null, "Moderate: 41 - 60%"],
          [null, "Strenuous: 61 - 79%"],
          [null, "All Out: 80% and above"],
        ]}
      />
      <p>
        Your Strain Target is a range for today, set from your Recovery and your recent training load. Today’s Strain is a running total
        until midnight.
      </p>
      {SOURCE_NOTE}
    </>
  ),
}

export const STRAIN_TARGET_INFO: InfoContent = {
  title: "Strain Target",
  body: (
    <p>Your Strain Target is a range for today, set from your Recovery and your Strain over the last 14 days. Inside it, training builds fitness without digging a recovery hole.</p>
  ),
}

export const SLEEP_INFO: InfoContent = {
  title: "How Sleep works",
  body: (
    <>
      <p>Sleep Performance scores last night against your need from six parts: time asleep, deep and REM sleep, how far your heart rate dipped, efficiency and how rarely you woke. Your need is a 7.5-hour goal, plus up to 1.7 hours for the day’s Strain, plus half your sleep debt (at most an hour).</p>
      <p>Sleep debt comes from the last 7 days’ sleep, naps included, against 7.5 hours each, recent nights counting most. Sleep consistency is how closely the times you are asleep agree across those days.</p>
      {SOURCE_NOTE}
    </>
  ),
}

export const TONIGHT_INFO: InfoContent = {
  title: "Tonight’s sleep",
  body: (
    <p>
      Bedtimes are worked back from your typical wake time and how efficiently you sleep. Peak gets you 100% of tonight’s need, Perform 85%,
      Get by 70%.
    </p>
  ),
}

export const ENERGY_INFO: InfoContent = {
  title: "Energy Bank",
  body: (
    <>
      <p>Energy Bank estimates how much energy you have in reserve, from 1 to 100. Sleep charges it, calm awake time charges it a little, and stress, including the stress of a workout, drains it. The level carries over from one day to the next, and shows from your eighth day. It is an estimate, not a measurement.</p>
      <Rows
        rows={[
          ["bg-recovery-green", "67-100: plenty in reserve."],
          ["bg-recovery-yellow", "34-66: pace yourself."],
          ["bg-recovery-red", "0-33: running low."],
        ]}
      />
    </>
  ),
}

export const STRAIN_RECOVERY_INFO: InfoContent = {
  title: "Strain & recovery",
  body: (
    <>
      <p>Your last 7&nbsp;days side by side: Day Strain in blue on the left scale and Recovery on the right, both from 0 to 100%.</p>
      <p>High strain on one day often shows up as lower Recovery the next morning. Days without a score are left as gaps.</p>
    </>
  ),
}

/** "Add activity" (Home's card button and the "+" menu): Pulse imports workouts, so this explains where they come from (§11 R2). */
export const ADD_ACTIVITY_INFO: InfoContent = {
  title: "Add an activity",
  body: (
    <>
      <p>Pulse reads your workouts from Fitbit through Google Health, so it cannot add one here.</p>
      <p>Start or log the workout in the Fitbit app. It appears in your activities after the next sync, with its Strain.</p>
    </>
  ),
}
