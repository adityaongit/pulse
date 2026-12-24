// Every destination search can open: the dashboard's metrics, the screens, the settings and the help pages. Built from
// the lists the app already has. Adding a screen to the app: add its row to PAGES (and its icon in Search.tsx).
import { DASHBOARD_METRICS, type DashboardKey } from "@/lib/dashboard"
import type { SearchEntry } from "@/lib/search"
import { metricHref, trendHref } from "@/lib/url"
import { SCORE_DOCS } from "../more/how-it-works/content"

export type SearchGroup = "scores" | "sleep" | "vitals" | "activity" | "body" | "nutrition" | "tools" | "settings" | "help"
export type CatalogueEntry = SearchEntry & {
  group: SearchGroup
  href: string
  /** The screen reads `?d=`: the link carries the selected day. */
  day: boolean
  /** Only for people who may use the coach. */
  coach?: boolean
}

/** Other words for a destination, by id. */
const ALIASES: Record<string, string> = {
  rhr: "rhr, resting hr, resting pulse",
  hrv: "hrv, variability",
  resp: "breathing rate, breaths",
  sleep: "sleep score, sleep quality",
  spo2: "spo2, oxygen saturation, oxygen",
  skin: "temp, temperature",
  core_temp: "temp, body temperature",
  consistency: "regularity, sleep schedule",
  hours: "sleep duration, how long I slept",
  restorative: "deep sleep, rem",
  debt: "sleep bank",
  hours_need: "sleep need",
  time_in_bed: "bedtime",
  strain: "effort, exertion",
  zones13: "heart rate zones",
  zones45: "heart rate zones",
  zones_all: "heart rate zones",
  strength: "weights, gym",
  steps: "walking",
  calories: "kcal, energy burned, burn",
  azm: "azm",
  sedentary_minutes: "sitting",
  floors: "stairs",
  elevation: "climb",
  vo2max: "vo2, cardio fitness, aerobic capacity",
  lean_mass: "muscle",
  weight: "scale",
  body_fat: "fat percentage",
  water: "hydration",
  calories_in: "food, intake",
  glucose: "blood sugar, sugar",
  recovery: "readiness",
  strainPage: "effort, exertion",
  healthspan: "Pulse Age, bio age, biological age",
  monitor: "illness, sick",
  stress: "stress level",
  heartRate: "hr, pulse",
  fitness: "training load, fitness level",
  activities: "workouts, exercise",
  energy: "body battery, energy level",
  weeklyPlan: "plan, targets, weekly targets",
  dailyGoals: "daily goals, targets",
  nutritionPage: "food, diet, macros, calories, protein",
  chart: "explorer, compare, history",
  breathe: "breathing, meditation, relax",
  record: "start activity, workout timer, live",
  agents: "mcp, chatgpt, api, token",
  journal: "check-in, diary, log",
  insights: "habits, behaviours",
  trends: "charts, history",
  reports: "weekly report, monthly report, summary",
  coach: "ai, chat, assistant",
  account: "profile, name, age, height, photo, password",
  source: "Google Health, Fitbit, sync",
  app: "theme, dark mode, appearance, install",
  notifications: "alerts, reminders",
  goals: "targets, sleep goal, heart rate zones",
  behaviours: "habits",
  coachSettings: "api key, ai key",
  coachMemory: "remembered facts, forget",
  data: "export, download, backup, restore, import",
  howItWorks: "help, faq",
}

/** The screens that read `?d=`. */
const DAY_PATHS = ["/recovery", "/strain", "/sleep", "/journal", "/health/healthspan", "/health/monitor", "/health/stress", "/health/heart-rate", "/health/energy", "/goals", "/weekly-plan", "/chart"]
const entry = (id: string, label: string, group: SearchGroup, href: string): CatalogueEntry => {
  const path = href.split(/[?#]/)[0]
  return { id, label, group, href, aliases: ALIASES[id]?.split(", ") ?? [], day: DAY_PATHS.includes(path) || /^\/(metric|trend)\//.test(path) }
}

// Each dashboard row's screen, as Home's rows open it (statSpecs in src/server/queries/home.ts): a Trend View for the
// scored rows, the metric's own screen for the rest, and these exceptions.
const TREND_ROWS = new Set<string>(["consistency", "hours", "restorative", "strain", "zones13", "zones45", "strength"])
const ROW_HREF: Partial<Record<DashboardKey, string>> = {
  sleep: "/sleep",
  debt: "/sleep",
  stress: "/health/stress",
  zones_all: "/strain",
  vo2max: "/health/fitness",
  lean_mass: metricHref("weight"),
}
/** Rows a page below already covers, or that open the same Trend View as another row. */
const SKIP_ROWS = new Set<string>(["recovery", "restorative_pct"])
/** The dashboard's "Recovery & sleep" rows, sorted into Scores, Sleep and Vitals. */
const ROW_GROUP: Partial<Record<DashboardKey, SearchGroup>> = { hrv: "vitals", rhr: "vitals", sleep: "sleep", consistency: "sleep", hours: "sleep", restorative: "sleep", debt: "sleep", stress: "scores", strain: "scores" }

const METRICS = DASHBOARD_METRICS.filter((m) => !SKIP_ROWS.has(m.key)).map((m) =>
  entry(m.key, m.label, ROW_GROUP[m.key] ?? (m.group as SearchGroup), ROW_HREF[m.key] ?? (TREND_ROWS.has(m.key) ? trendHref(m.key) : metricHref(m.key)))
)

const PAGES = [
  // Trend Views with no dashboard row.
  entry("efficiency", "Sleep efficiency", "sleep", trendHref("efficiency")),
  entry("time_in_bed", "Time in bed", "sleep", trendHref("time_in_bed")),
  entry("hours_need", "Hours vs. needed", "sleep", trendHref("hours_need")),
  entry("recovery", "Recovery", "scores", "/recovery"),
  entry("strainPage", "Strain", "scores", "/strain"),
  entry("healthspan", "Healthspan", "scores", "/health/healthspan"),
  entry("monitor", "Health Monitor", "scores", "/health/monitor"),
  entry("energy", "Energy Bank", "scores", "/health/energy"),
  entry("heartRate", "Heart rate", "vitals", "/health/heart-rate"),
  entry("fitness", "Fitness", "activity", "/health/fitness"),
  entry("activities", "Activities", "activity", "/activities"),
  entry("dailyGoals", "Goals", "activity", "/goals"),
  entry("weeklyPlan", "Weekly plan", "activity", "/weekly-plan"),
  entry("nutritionPage", "Nutrition", "nutrition", "/nutrition"),
  entry("breathe", "Breathe", "tools", "/breathe"),
  entry("record", "Record an activity", "tools", "/?start-activity=1"),
  entry("journal", "Journal", "tools", "/journal"),
  entry("insights", "Behaviour insights", "tools", "/journal/insights"),
  entry("trends", "Trends", "tools", "/trends"),
  entry("chart", "Chart explorer", "tools", "/chart"),
  entry("reports", "Reports", "tools", "/reports"),
  { ...entry("coach", "Coach", "tools", "/coach"), coach: true },
]

const SETTINGS = [
  entry("account", "Account", "settings", "/settings?s=account"),
  entry("goals", "Goals & zones", "settings", "/settings?s=goals"),
  entry("source", "Data source", "settings", "/settings?s=source"),
  entry("app", "App", "settings", "/settings?s=app"),
  entry("notifications", "Notifications", "settings", "/settings?s=app"),
  entry("agents", "Agents", "settings", "/settings?s=agents"),
  entry("behaviours", "Behaviours", "settings", "/more/behaviours"),
  { ...entry("coachSettings", "Coach settings", "settings", "/settings?s=coach"), coach: true },
  { ...entry("coachMemory", "Coach memory", "settings", "/coach/memory"), coach: true },
  entry("data", "Your data", "settings", "/more/data"),
]

const HELP = [entry("howItWorks", "How Pulse works", "help", "/more/how-it-works"), ...SCORE_DOCS.map((d) => entry(`how-${d.slug}`, d.name, "help", `/more/how-it-works/${d.slug}`))]

/** Every destination, in tie order: metrics, then pages, then settings, then help. */
export const CATALOGUE: CatalogueEntry[] = [...METRICS, ...PAGES, ...SETTINGS, ...HELP]

/** Shown before anything is typed. */
export const SUGGESTED = ["recovery", "sleep", "strainPage", "hrv", "rhr", "vo2max", "energy", "stress"]
