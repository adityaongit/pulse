// Backup and restore (More › Your data): one JSON file with what Pulse holds and Google does not. The profile, the
// journal with its behaviours and notes, what was logged in Pulse, workouts made in Pulse, the dashboard, every
// user_prefs value, and the coach's chats and memories. Never tokens, provider keys, passwords, emails or user ids.
// A restore writes for the user in `ctx` only, whatever the file says, in one transaction, and can be run twice. Pulse
// Mobile writes the same envelope (its src/actions/backup.ts); the parts whose shapes match are read.
import { validateUIMessages, type UIMessage } from "ai";
import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { behavior } from "@/lib/behaviors";
import { isDashboardKey } from "@/lib/dashboard";
import { CYCLE_SYMPTOMS, FLOWS, LOG_TYPES, MEALS, MOODS, OVULATION_RESULTS, SYMPTOMS, VALENCES, type LogType } from "@/lib/log";
import { inDayRange } from "@/lib/url";
import { activityIn } from "./coach/activity";
import { settlePending } from "./coach/approvals";
import { getMemories, Memory, restoreMemories } from "./coach/memory";
import { titleOf } from "./coach/store";
import { coachTexts } from "./coach/texts";
import { coachTools } from "./coach/tools";
import type { Db } from "./db";
import { coachChats, dashboardMetrics, exercises, intradayDirty, journalEntries, journalNotes, journalTags, loggedEntries, profile, userPrefs } from "./db/schema";
import { DEFAULT_JOURNAL_TAGS, MAX_TAGS } from "./journalTags";
import { dataKey } from "./log";
import { PREF_KEYS, type PrefKey, setPref } from "./prefs";
import { ProfileInput, saveHrZones, saveProfile, saveSleepGoal, SleepGoalInput } from "./profile";
import { ctxOf, todayOf, type QueryCtx } from "./queries/common";
import { daysBetween, localDay } from "./time";

export const BACKUP_VERSION = 1;

// ── The file ─────────────────────────────────────────────────────────────────

/** Everything a backup carries for the user in `ctx`. */
export async function collectBackup(ctx: QueryCtx) {
  const { db, userId } = ctx;
  const p = profile;
  const [[mine], journal, tags, notes, logs, workouts, dashboard, prefs, chats, memories] = await Promise.all([
    db
      .select({ birthDate: p.birthDate, sex: p.sex, maxHr: p.maxHr, heightCm: p.heightCm, waistCm: p.waistCm, timeZone: p.timeZone, timeFormat: p.timeFormat, hours: p.sleepGoalHours, method: p.sleepGoalMethod, hrZones: p.hrZones })
      .from(p)
      .where(eq(p.userId, userId)),
    db
      .select({ day: journalEntries.day, tag: journalEntries.tag, value: journalEntries.value, detail: journalEntries.detail })
      .from(journalEntries)
      .where(eq(journalEntries.userId, userId))
      .orderBy(asc(journalEntries.day), asc(journalEntries.tag)),
    db
      .select({ tag: journalTags.tag, label: journalTags.label, isDefault: journalTags.isDefault, hidden: journalTags.hidden, position: journalTags.position })
      .from(journalTags)
      .where(eq(journalTags.userId, userId))
      .orderBy(asc(journalTags.position), asc(journalTags.seq)),
    db.select({ day: journalNotes.day, text: journalNotes.text }).from(journalNotes).where(eq(journalNotes.userId, userId)).orderBy(asc(journalNotes.day)),
    // Not `google_name`: it can hold the Google account's id.
    db
      .select({ id: loggedEntries.id, type: loggedEntries.type, ts: loggedEntries.ts, day: loggedEntries.day, data: loggedEntries.data, createdAt: loggedEntries.createdAt, source: loggedEntries.source })
      .from(loggedEntries)
      .where(and(eq(loggedEntries.userId, userId), eq(loggedEntries.source, "pulse")))
      .orderBy(asc(loggedEntries.ts)),
    db
      .select({ id: exercises.id, day: exercises.day, startTs: exercises.startTs, endTs: exercises.endTs, type: exercises.type, name: exercises.name, calories: exercises.calories, distanceM: exercises.distanceM })
      .from(exercises)
      .where(and(eq(exercises.userId, userId), eq(exercises.source, "pulse")))
      .orderBy(asc(exercises.startTs)),
    db.select({ key: dashboardMetrics.key }).from(dashboardMetrics).where(eq(dashboardMetrics.userId, userId)).orderBy(asc(dashboardMetrics.position)),
    db.select({ key: userPrefs.key, data: userPrefs.data }).from(userPrefs).where(eq(userPrefs.userId, userId)),
    db
      .select({ id: coachChats.id, title: coachChats.title, createdAt: coachChats.createdAt, updatedAt: coachChats.updatedAt, messages: coachChats.messages })
      .from(coachChats)
      .where(eq(coachChats.userId, userId))
      .orderBy(asc(coachChats.updatedAt)),
    getMemories(db, userId),
  ]);
  const { hours, method, ...own } = mine ?? {};
  return {
    app: "pulse",
    kind: "backup",
    version: BACKUP_VERSION,
    createdAt: ctx.now * 1000,
    profile: mine ? { ...own, sleepGoal: hours == null ? null : { hours, method: method ?? "manual" } } : null,
    journal,
    tags,
    notes,
    logs,
    exercises: workouts,
    dashboard: dashboard.map((d) => d.key),
    // The memories go under `coach`, where Pulse Mobile keeps them too.
    prefs: Object.fromEntries(prefs.filter((r) => r.key !== "coach_memories" && isPrefKey(r.key)).map((r) => [r.key, r.data])),
    coach: { chats, memories: memories.facts, remember: memories.on },
  };
}

const isPrefKey = (k: string): k is PrefKey => (PREF_KEYS as readonly string[]).includes(k);

// ── Reading a file ───────────────────────────────────────────────────────────

const keysOf = <T extends readonly (readonly [string, ...unknown[]])[]>(list: T) => list.map((x) => x[0]) as unknown as [T[number][0], ...T[number][0][]];
const Ts = z.number().int().min(0).max(4_102_444_800); // 2100
const Id = z.string().min(1).max(200);
const Tag = z.string().min(1).max(64);
const tenth = z.number().transform((g) => Math.round(g * 10) / 10);
const grams = tenth.pipe(z.number().min(0).max(1000)).nullable().default(null);

/** The same limits as the log sheets (logging.ts); a phone's extra fields are dropped. */
const LOG_DATA: Record<LogType, z.ZodType> = {
  "hydration-log": z.object({ ml: z.number().transform(Math.round).pipe(z.number().min(10).max(5000)) }),
  "nutrition-log": z.object({
    name: z.string().trim().transform((s) => s.slice(0, 80) || null).nullable().default(null),
    // An unknown meal is a snack, as in the Google import (sources/google/map.ts).
    meal: z.enum(keysOf(MEALS)).catch("SNACK"),
    kcal: z.number().transform(Math.round).pipe(z.number().min(0).max(10_000)),
    protein: grams,
    carbs: grams,
    fat: grams,
  }),
  weight: z.object({ kg: tenth.pipe(z.number().min(20).max(300)) }),
  "body-fat": z.object({ pct: tenth.pipe(z.number().min(2).max(75)) }),
  moods: z.object({ moods: z.array(z.enum(keysOf(MOODS))).min(1).max(5), valence: z.enum(keysOf(VALENCES)).nullable().default(null) }),
  symptoms: z.object({ symptoms: z.array(z.enum(keysOf(SYMPTOMS))).min(1).max(10) }),
  "menstrual-period": z
    .object({ start: z.iso.date(), end: z.iso.date(), flow: z.enum(keysOf(FLOWS)).nullable().default(null) })
    .refine((p) => p.end >= p.start && daysBetween(p.start, p.end) <= 14),
  "ovulation-test": z.object({ result: z.enum(keysOf(OVULATION_RESULTS)) }),
};
const isLogType = (t: string): t is LogType => (LOG_TYPES as readonly string[]).includes(t);

const Entry = z.object({
  day: z.iso.date(),
  tag: Tag,
  value: z.number().int().min(0).max(1000),
  detail: z.number().int().min(0).max(1440).nullable().default(null),
});
const TagRow = z.object({ tag: Tag, label: z.string().trim().min(1).max(40), hidden: z.boolean().default(false), position: z.number().int().min(0).max(1_000_000).default(0), removed: z.boolean().optional() });
const Note = z.object({ day: z.iso.date(), text: z.string().trim().min(1).max(2000) });
const Log = z.object({ id: Id, type: z.string(), ts: Ts, day: z.iso.date(), data: z.unknown(), createdAt: Ts.optional(), source: z.string().optional() });
const Exercise = z
  .object({
    id: Id,
    day: z.iso.date(),
    startTs: Ts,
    endTs: Ts,
    type: z.string().regex(/^[A-Z0-9_]{1,64}$/),
    name: z.string().max(200).nullable().default(null),
    calories: z.number().min(0).max(100_000).nullable().default(null),
    distanceM: z.number().min(0).max(10_000_000).nullable().default(null),
  })
  .refine((e) => e.endTs > e.startTs && e.endTs - e.startTs <= 2 * 86_400);
const Chat = z.object({ id: z.string().regex(/^[\w-]{8,64}$/), title: z.string().trim().max(200).default(""), createdAt: Ts.optional(), updatedAt: Ts, messages: z.array(z.unknown()).min(1).max(5000) });
/** Most JSON one choice may take. Each is read back through its owner's schema (prefs.ts), so only the size is judged here. */
const PREF_BYTES = 100_000;

const obj = (x: unknown): Record<string, unknown> => (typeof x === "object" && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);

/** The choices Pulse Mobile keeps as JSON text under its own keys. */
const MOBILE_PREFS: Record<string, PrefKey> = {
  "pulse.goals": "goals",
  "pulse.weeklyPlan": "weekly_plan",
  "pulse.nutrition.targets": "nutrition_targets",
  "pulse.home.layout": "home_layout",
  "pulse.breathe.log": "breathe_log",
};

function fromMobile(settings: Record<string, unknown>): { prefs: Record<string, unknown>; dashboard: unknown } {
  const read = (key: string): unknown => {
    try {
      return typeof settings[key] === "string" ? JSON.parse(settings[key]) : null;
    } catch {
      return null;
    }
  };
  const prefs: Record<string, unknown> = Object.fromEntries(Object.entries(MOBILE_PREFS).map(([from, to]) => [to, read(from)]));
  if (typeof settings["pulse.journal.hidden"] === "string") prefs.journal_hidden = settings["pulse.journal.hidden"] === "1";
  return { prefs, dashboard: read("pulse.dashboard") };
}

/** A file's rows, each checked on its own: one damaged row is left out and counted, never the whole file. */
export type Backup = NonNullable<ReturnType<typeof parseBackup>>;

/** Reads a backup, or null when the text isn't one of Pulse's (or comes from a newer Pulse). */
export function parseBackup(text: string) {
  let x: Record<string, unknown>;
  try {
    // Postgres stores no NUL character, in text or JSON.
    x = obj(JSON.parse(text, (_, v) => (typeof v === "string" ? v.replaceAll("\0", "").toWellFormed() : v)));
  } catch {
    return null;
  }
  if (x.app !== "pulse" || x.kind !== "backup" || typeof x.version !== "number" || !(x.version >= 1 && x.version <= BACKUP_VERSION)) return null;
  let skipped = 0;
  const each = <T>(rows: unknown, schema: z.ZodType<T>): T[] =>
    list(rows).flatMap((row) => {
      const r = schema.safeParse(row);
      if (!r.success) skipped++;
      return r.success ? [r.data] : [];
    });

  const mobile = !("prefs" in x);
  const coach = obj(x.coach);
  const chosen = mobile ? fromMobile(obj(x.settings)) : { prefs: obj(x.prefs), dashboard: x.dashboard };
  const prefs: [PrefKey, unknown][] = [];
  for (const [k, v] of Object.entries(chosen.prefs)) {
    if (!isPrefKey(k) || k === "coach_memories" || v === null || v === undefined) continue;
    if (JSON.stringify(v).length > PREF_BYTES) skipped++;
    else prefs.push([k, v]);
  }
  const file = {
    mobile,
    profile: x.profile ? obj(x.profile) : null,
    journal: each(x.journal, Entry),
    tags: each(x.tags, TagRow),
    notes: each(x.notes, Note),
    // Only what was logged in Pulse: another app's entries come from Google.
    logs: each(x.logs, Log).filter((l) => l.source === undefined || l.source === "pulse"),
    exercises: each(x.exercises, Exercise),
    /** Workouts recorded on the phone, with their heart rate: Pulse has no place for them, so they are only counted. */
    recorded: mobile ? list(x.workouts).length : 0,
    dashboard: [...new Set(list(chosen.dashboard).filter((k): k is string => typeof k === "string" && isDashboardKey(k)))],
    prefs,
    chats: each(coach.chats, Chat),
    memories: each(coach.memories, Memory),
    remember: typeof coach.remember === "boolean" ? coach.remember : undefined,
  };
  return { ...file, skipped };
}

// ── Writing it back ──────────────────────────────────────────────────────────

const CHUNK = 500;
async function inChunks<T>(rows: T[], write: (part: T[]) => PromiseLike<unknown>) {
  for (let i = 0; i < rows.length; i += CHUNK) await write(rows.slice(i, i + CHUNK));
}
/** One row per key, the last one winning: an upsert can't touch a row twice. */
const lastBy = <T>(rows: T[], key: (r: T) => string) => [...new Map(rows.map((r) => [key(r), r])).values()];

/** The backup's profile over the stored one, clock format, sleep goal and zones included. Returns how many parts were unusable. */
async function restoreProfile(db: Db, ctx: QueryCtx, p: Record<string, unknown>): Promise<number> {
  const hours = obj(p.display).hours; // Pulse Mobile's clock choice
  const input = ProfileInput.safeParse({
    birthDate: p.birthDate,
    sex: p.sex,
    maxHr: p.maxHr ?? null,
    heightCm: p.heightCm ?? null,
    waistCm: p.waistCm,
    timeZone: p.timeZone,
    timeFormat: p.timeFormat ?? (hours === 12 || hours === 24 ? String(hours) : ctx.profile.timeFormat),
  });
  if (!input.success) return 1;
  let bad = 0;
  await saveProfile(db, ctx.userId, input.data);
  if (p.sleepGoal) {
    const goal = SleepGoalInput.safeParse(p.sleepGoal);
    if (goal.success) await saveSleepGoal(db, ctx.userId, goal.data);
    else bad++;
  }
  if (p.hrZones !== undefined) {
    const zones = z.array(z.number()).nullable().safeParse(p.hrZones);
    if (!zones.success || "error" in (await saveHrZones(db, ctx.userId, zones.data))) bad++;
  }
  return bad;
}

/** Behaviours: the file's order and hidden ones, new ones while there is room. Returns the tags the journal may use. */
async function restoreTags(db: Db, userId: number, b: Backup): Promise<Set<string>> {
  const t = journalTags;
  const mine = new Set((await db.select({ tag: t.tag }).from(t).where(eq(t.userId, userId))).map((r) => r.tag));
  const defaults = new Set<string>(DEFAULT_JOURNAL_TAGS.map((d) => d.tag));
  const wanted = lastBy(b.tags, (r) => r.tag);
  // An answer to a catalogue behaviour the file doesn't list still counts, hidden.
  const listed = new Set(wanted.map((r) => r.tag));
  for (const tag of new Set(b.journal.map((j) => j.tag))) {
    const known = behavior(tag);
    if (known && !listed.has(tag) && !mine.has(tag)) wanted.push({ tag, label: known.label, hidden: true, position: 0 });
  }
  for (const { tag, label, position, ...r } of wanted) {
    const hidden = r.hidden || r.removed === true;
    if (mine.has(tag)) await db.update(t).set({ hidden, position }).where(and(eq(t.userId, userId), eq(t.tag, tag)));
    else if (mine.size < MAX_TAGS) {
      await db.insert(t).values({ userId, tag, label: behavior(tag)?.label ?? label, isDefault: defaults.has(tag), hidden, position }).onConflictDoNothing();
      mine.add(tag);
    }
  }
  return mine;
}

/** A finished tool call, as the chat stores it. Anything still open, or a confirmation, is not brought back. */
const DONE = new Set(["output-available", "output-error", "output-denied"]);

/** A chat's messages, rebuilt from the parts Pulse shows; a message its tools no longer read keeps only its words. */
async function chatMessages(raw: unknown[], tools: ReturnType<typeof coachTools>, textOnly: boolean): Promise<UIMessage[]> {
  const out: UIMessage[] = [];
  for (const [i, x] of raw.entries()) {
    const m = obj(x);
    if (m.role !== "user" && m.role !== "assistant") continue;
    const parts = list(m.parts).flatMap((y) => {
      const p = obj(y);
      if (p.type === "text" && typeof p.text === "string" && p.text) return [{ type: "text", text: p.text }];
      if (p.type === "step-start" && !textOnly) return [{ type: "step-start" }];
      if (textOnly || m.role !== "assistant" || typeof p.type !== "string" || !p.type.startsWith("tool-")) return [];
      const { type, toolCallId, state, input, output, errorText, approval } = p;
      return [{ type, toolCallId, state, input, ...(output !== undefined && { output }), ...(errorText !== undefined && { errorText }), ...(approval !== undefined && { approval }) }];
    });
    const base = { id: typeof m.id === "string" && m.id && m.id.length <= 100 ? m.id : `restored-${i}`, role: m.role };
    const activity = m.role === "user" ? activityIn(m as unknown as UIMessage) : null;
    const [settled] = settlePending([{ ...base, ...(activity && { metadata: { activity } }), parts } as UIMessage]);
    const full = { ...settled, parts: settled.parts.filter((p) => !("state" in p) || DONE.has(String(p.state))) };
    const words = { ...full, parts: full.parts.filter((p) => p.type === "text") };
    const kept = await validateUIMessages({ messages: [full], tools }).then(() => full, () => words);
    if (kept.parts.some((p) => p.type !== "step-start")) out.push(kept);
  }
  return out;
}

/** What a restore says when it is done. `recorded`: workouts recorded on a phone, which are not brought over. */
export type Restored = { skipped: number; recorded: number };

/**
 * Writes a backup for the user in `ctx`, in one transaction. The profile, dashboard and choices become the backup's; a
 * journal answer or note in the file replaces that day's; everything else is added next to what is there, and what is
 * already there stays once. Marks the days whose scores depend on it. The caller wakes the worker.
 */
export async function restoreBackup(ctx: QueryCtx, b: Backup): Promise<Restored> {
  const { userId } = ctx;
  return ctx.db.transaction(async (db) => {
    let skipped = b.skipped;
    if (b.profile) skipped += await restoreProfile(db, ctx, b.profile);
    const me = await ctxOf(db, userId); // the restored time zone and sex
    const today = todayOf(me);
    const usable = (day: string) => inDayRange(day, today) || (skipped++, false);
    /** The day the file gives a moment, unless it can't be that one in any time zone near the user's. */
    const dayOf = (ts: number, day: string) => {
      const here = localDay(ts, me.timeZone);
      return Math.abs(daysBetween(here, day)) <= 1 ? day : here;
    };
    const dirty = new Set<string>();

    const tags = await restoreTags(db, userId, b);
    const answers = lastBy(b.journal, (j) => `${j.day} ${j.tag}`).filter((j) => (tags.has(j.tag) || (skipped++, false)) && usable(j.day));
    const e = journalEntries;
    await inChunks(answers, (part) =>
      db
        .insert(e)
        .values(part.map((j) => ({ userId, day: j.day, tag: j.tag, value: j.value, detail: j.value ? j.detail : null })))
        .onConflictDoUpdate({
          target: [e.userId, e.day, e.tag],
          // A phone's backup has no follow-up answers: the same answer keeps the one it has.
          set: { value: sql`excluded.value`, detail: sql`case when excluded.value = ${e.value} then coalesce(excluded.detail, ${e.detail}) else excluded.detail end` },
        }),
    );
    for (const j of answers) dirty.add(j.day);

    const n = journalNotes;
    await inChunks(lastBy(b.notes, (r) => r.day).filter((r) => usable(r.day)), (part) =>
      db.insert(n).values(part.map((r) => ({ userId, day: r.day, text: r.text }))).onConflictDoUpdate({ target: [n.userId, n.day], set: { text: sql`excluded.text` } }),
    );

    const l = loggedEntries;
    const logKey = (r: { type: string; ts: number; data: unknown }) => `${r.type} ${r.ts} ${dataKey(r.data)}`;
    // The same entry can be here already under another id: read back from Google, or restored before.
    const held = new Set((await db.select({ type: l.type, ts: l.ts, data: l.data }).from(l).where(eq(l.userId, userId))).map(logKey));
    const female = me.profile.sex === "female";
    const logs = b.logs.flatMap((r) => {
      const data = isLogType(r.type) ? LOG_DATA[r.type].safeParse(r.data) : null;
      const cycle = r.type === "menstrual-period" || r.type === "ovulation-test" || (r.type === "symptoms" && !!data?.success && (data.data as { symptoms: string[] }).symptoms.some((s) => CYCLE_SYMPTOMS.has(s)));
      // Cycle entries never exist on a male profile (logging.ts).
      if (!data?.success || (cycle && !female) || r.ts > me.now + 60) {
        skipped++;
        return [];
      }
      const row = { userId, id: r.id, type: r.type, ts: r.ts, day: dayOf(r.ts, r.day), data: data.data, createdAt: Math.min(r.createdAt ?? r.ts, me.now) };
      if (!usable(row.day) || held.has(logKey(row))) return [];
      held.add(logKey(row));
      return [row];
    });
    await inChunks(logs, (part) => db.insert(l).values(part).onConflictDoNothing());
    // Mood is a behaviour in journal impact; nothing else logged feeds a score.
    for (const r of logs) if (r.type === "moods") dirty.add(r.day);

    const workouts = b.exercises.map((w) => ({ ...w, day: dayOf(w.startTs, w.day) })).filter((w) => (w.endTs <= me.now + 60 || (skipped++, false)) && usable(w.day));
    await inChunks(workouts, (part) => db.insert(exercises).values(part.map((w) => ({ ...w, userId, source: "pulse" }))).onConflictDoNothing());
    for (const w of workouts) dirty.add(w.day);

    if (b.dashboard.length) {
      await db.delete(dashboardMetrics).where(eq(dashboardMetrics.userId, userId));
      await db.insert(dashboardMetrics).values(b.dashboard.map((key, position) => ({ userId, key, position })));
    }
    for (const [key, value] of b.prefs) await setPref(db, userId, key, value);

    if (b.memories.length || b.remember !== undefined) skipped += await restoreMemories(db, userId, b.memories, b.remember);
    if (b.chats.length) {
      const tools = coachTools(me, await coachTexts(db));
      const c = coachChats;
      for (const chat of b.chats) {
        const messages = await chatMessages(chat.messages, tools, b.mobile);
        if (!messages.length) {
          skipped++;
          continue;
        }
        const updatedAt = Math.min(chat.updatedAt, me.now);
        const set = { title: chat.title || titleOf(messages), messages, updatedAt };
        await db
          .insert(c)
          .values({ userId, id: chat.id, createdAt: Math.min(chat.createdAt ?? updatedAt, updatedAt), ...set })
          // A chat that went on after the backup keeps what was said since.
          .onConflictDoUpdate({ target: [c.userId, c.id], set, setWhere: sql`${c.updatedAt} < ${updatedAt}` });
      }
    }

    await inChunks([...dirty], (part) => db.insert(intradayDirty).values(part.map((day) => ({ userId, day }))).onConflictDoNothing());
    return { skipped, recorded: b.recorded };
  });
}
