# Cooper 1968 VO2max estimate

Code: `src/core/algorithms/cooper.ts`. Tests: `cooper.test.ts`. Used by the Fitness page only.

Pulse estimates VO2max from running pace with Kenneth Cooper's 1968 12-minute field test:

```
VO2max = (distance covered in 12 minutes, metres − 504.9) / 44.73
```

The equation is a regression of measured treadmill VO2max on 12-minute run distance (Cooper, *JAMA* 1968). It is an estimate, not a lab value: an ordinary run is not a maximal test.

## From a run

Pulse has no 12-minute test field. It uses the fastest run that qualifies:

1. Keep runs only (`RUNNING`, `TRAIL_RUNNING`, and similar types) with a positive distance.
2. Drop runs shorter than 10 minutes: their average pace does not represent a 12-minute effort.
3. Project each run's average speed to 12 minutes: `distance12 = distance × 12 / durationMinutes`.
4. Pick the highest resulting VO2max in the last 90 days. A tie goes to the newer run.
5. Round only for display. The percentile and category come from the same FRIEND table as `fitness-level.md`.

The Fitness hero, percentile, trend and the Health hub's Fitness card use this estimate, so the two screens agree. Healthspan (Pulse Age) keeps Fitbit's own `run-vo2-max` / `daily-vo2-max` value.

## Constants

| Constant | Value | Kind |
|---|---|---|
| `cooperConfig.testMinutes` | 12 | cited: Cooper 1968 |
| `cooperConfig.interceptM` | 504.9 | cited: Cooper 1968 |
| `cooperConfig.divisor` | 44.73 | cited: Cooper 1968 |
| `cooperConfig.minRunMinutes` | 10 | *tunable*: avoids projecting a sprint |
| `cooperConfig.lookbackDays` | 90 | *tunable*: matches the Healthspan run rule |

## Worked examples

- **A 30-minute 5 km run.** Average speed 166.7 m/min, so 2000 m in 12 minutes. `(2000 − 504.9) / 44.73 = 33.4 mL/kg/min`.
- **A 15-minute 3 km run.** 200 m/min, so 2400 m. `(2400 − 504.9) / 44.73 = 42.4 mL/kg/min`.
- **A 5-minute 2 km sprint.** Dropped: under 10 minutes.
- **A 30-minute 2.5 km jog.** 1000 m in 12 minutes, below the 504.9 m intercept, so no estimate is shown.

## Sources

- Cooper KH. A means of assessing maximal oxygen intake: correlation between field and treadmill testing. *JAMA* 1968;203(3):201–204. doi:10.1001/jama.1968.03140030033008.
- Bandyopadhyay A. Validity of Cooper's 12-minute run test for estimation of maximum oxygen uptake in male university students. *Biol Sport* 2015;32(1):59–63. doi:10.5604/20831862.1127283. Reports a modified equation for sedentary men; Pulse keeps the original Cooper equation.
