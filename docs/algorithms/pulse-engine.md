# The Pulse engine

Code: `src/core/engine/`, wired into the pipeline by `src/server/pipeline/engine.ts`. Tests sit beside each file.

Pulse (this web app) and Pulse Mobile score with the same engine. The files in `src/core/engine/` and the shared ones in `src/core/algorithms/` and `src/core/scoring/` are copies of Pulse Mobile's, and `src/server/pipeline/__parity__/` holds Pulse Mobile's scores for the demo history, which a test compares with ours. `SCORING_VERSION` in `src/server/pipeline/types.ts` carries the same number in both apps.

When an algorithm changes, change it in Pulse Mobile first, copy the file here, raise `SCORING_VERSION`, and refresh the parity file. A new `SCORING_VERSION` makes the worker rescore every stored day, so the old numbers never mix with the new ones.

## Flow

```mermaid
flowchart LR
  G[(Google Health)] --> SYNC[Sync: heart rate, HRV every 5 min, steps, sleep, workouts]
  SYNC --> DB[(Postgres)]
  DB --> S1[Stage 1: one day's aggregates and strain units]
  S1 --> B[60-day baselines, earlier days only]
  S1 --> SL[Sleep Score, Bank, Consistency, Needed]
  B --> R[Recovery]
  SL --> R
  S1 --> ST[Strain and Cardio Load]
  R --> T[Strain Target]
  ST --> T
  S1 --> X[Stress, 6-minute slots]
  X --> E[Energy Bank]
  SL --> E
  S1 --> A[Pulse Age, weekly]
  R --> D[(daily_scores)]
  T --> D
  E --> D
  A --> D
```

A day's score reads only that day and earlier days. A night belongs to the day it ends on.

## The scores

| Score | Range | How it is made | File |
|---|---|---|---|
| Recovery | 1–100 % | 0.4 × HRV + 0.3 × resting heart rate + 0.3 × Sleep Score. Respiratory rate then moves it by up to ±10 points, and a raised skin temperature lowers it by up to 30. HRV and resting heart rate map z from −1 to +1 against the 60-day baseline onto 0–100. | `recovery.ts` |
| Sleep Score | 0–100 % | Six weighted parts, each against a target for age and sex. A part without data is dropped and the rest are reweighted. | `sleep.ts` |
| Sleep need | 6.5–11 h | The sleep goal (7.5 h unless set), plus up to 1.7 h for the day's strain, plus half the sleep bank's debt, at most an hour. | `sleep.ts` |
| Sleep consistency | 0–100 % | How far the asleep minutes of up to 7 recent days agree, minute by minute. Needs 2 days. | `sleep.ts` |
| Strain | 0 to about 129 % | 16 × atan(steps ÷ 7,000) + 66 × atan(units ÷ 20,000). Units weigh each second by its heart-rate zone. The ring is full at 100. | `strain.ts` |
| Strain Target | a range in % | A weighted average of the last 14 days' strain, moved by up to 30 % either way by today's Recovery. | `strain.ts` |
| Cardio Load | ratio | Workout TRIMP averaged over a short and a long window, and the ratio between them. | `strain.ts` |
| Stress | 0–100 | Each 6-minute slot's heart rate placed on your own 30-day awake distribution. A recent HRV reading makes up 40 % of the slot when there is one. Medium starts at 30, high at 60. | `stress.ts` |
| Energy Bank | 1–100 | Sleep charges it, waking time drains it, faster under stress. It carries over midnight and is shown after a 7-day warm-up. | `energyBank.ts` |
| Pulse Age | years | Eight factors over 28 days, each a hazard ratio turned into years. Updated weekly, and needs five factors. | `pulseAge.ts` |
| Behaviour insights | points | Days after a "yes" against days after a "no" over 90 days, at least 5 of each, with a pooled t-test. | `journal.ts` |

Heart-rate zones start at 50, 60, 70, 80 and 90 % of max heart rate, or at the person's own bounds from Settings › Goals & zones.

## Scores beside the engine

These read the engine's results and live in `src/core/algorithms/`:

| Value | File |
|---|---|
| HRV status: the 7-day average against your usual range | `hrvStatus.ts` |
| Training readiness, training status, training effect and recovery time | `trainingReadiness.ts`, `trainingStatus.ts`, `trainingEffect.ts` |
| Activity cost: Recovery on the morning after each kind of workout | `activityCost.ts` |
| Detected activities: long stretches of raised heart rate with no workout logged | `autoWorkout.ts` |
| Fitness level and fitness age | `fitnessLevel.ts` |
| Health Monitor ranges and the illness signal | `healthMonitor.ts`, `../scoring/illness.ts` |

## Honest states

A score shows from the first day it can be computed and is marked Provisional until its history is long enough. Recovery needs a second night, because the first has nothing to compare with. When a required input is missing there is no score, and the reason is stored with it.

## Differences from Pulse Mobile

Pulse Mobile reads Health Connect. This app reads the Google Health API, so the same night can arrive with small differences (rounding, a source Google leaves out). With identical inputs the scores are identical; the parity test checks that.
