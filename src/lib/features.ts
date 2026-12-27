/**
 * UI that matches the reference app but has no data source in Pulse yet. Each component is built and kept off
 * until its backend exists; turning a flag on is the only change needed to show it.
 */
export const FEATURES = {
  /** Record an activity with a timer, and live heart rate from a strap where the browser has Web Bluetooth. Kept in Pulse. */
  startActivity: true,
  /** Add a past activity by hand (type, start and end). Kept in Pulse, never written to Google Health. */
  logActivity: true,
  /** Log a strength session exercise by exercise. */
  strengthTrainer: false,
  /** Share a live workout card. */
  liveShare: false,
  /** A multi-day coaching plan with progress. */
  myPlan: false,
  /** A smart alarm set from Pulse. Fitbit's alarms are not readable through Google Health. */
  sleepAlarm: false,
  /** The night's stress line with its high, medium and low share. Pulse scores only the high share, a row on Sleep. */
  sleepStress: false,
  /** Weekly zone, strength and step goals. Pulse has no goals or weekly plan. */
  goals: false,
  /** Health's Blood Pressure Insights (Beta). Pulse reads no blood pressure. */
  bloodPressure: false,
  /** An activity's strain split into cardio and muscular load. Pulse measures heart rate only. */
  muscularLoad: false,
} as const
