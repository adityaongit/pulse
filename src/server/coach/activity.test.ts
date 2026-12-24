import { beforeAll, expect, it } from "vitest";
import { MockLanguageModelV4 } from "ai/test";
import type { Db } from "../db";
import { sleepSessions } from "../db/schema";
import { addUser, ctxFor, seeded, USER } from "../testing";
import { activityFacts, activityQuestion, activityTake } from "./activity";
import { addMemory } from "./memory";
import { PER_MINUTE } from "./store";
import { defaultTexts } from "./texts";

const DAY = "2026-10-02";
const at = (iso: string) => Date.parse(iso) / 1000;
let db: Db;
beforeAll(async () => {
  db = await seeded();
  await db.insert(sleepSessions).values({ userId: USER, id: "nap-1", day: DAY, startTs: at("2026-10-02T08:00:00+05:30"), endTs: at("2026-10-02T08:30:00+05:30"), isMain: false, processed: true, asleepMin: 25, source: "test" });
});

/** A model that answers with each of `texts` in turn, and what it was asked. */
function scripted(...texts: (string | Error)[]) {
  const prompts: string[] = [];
  const model = new MockLanguageModelV4({
    doGenerate: async ({ prompt }) => {
      prompts.push(JSON.stringify(prompt));
      const text = texts[Math.min(prompts.length, texts.length) - 1];
      if (text instanceof Error) throw text;
      return { content: [{ type: "text", text }], finishReason: { unified: "stop", raw: undefined }, usage: { inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 1, text: 1, reasoning: undefined } }, warnings: [] };
    },
  });
  return { prompts, m: { model, provider: "mock", instructions: null } };
}
const night = { kind: "sleep", id: DAY } as const;

it("facts are this user's own: a night without the plan for tonight, a nap on its own, nothing for another user", async () => {
  const sleep = await activityFacts(ctxFor(db), night);
  expect(sleep).toMatchObject({ kind: "sleep", day: DAY, planner: undefined });
  expect(await activityFacts(ctxFor(db), { kind: "nap", id: "nap-1" })).toMatchObject({ kind: "nap", day: DAY, durationMinutes: 30, asleepMinutes: 25 });
  expect(await activityQuestion(ctxFor(db), { kind: "nap", id: "nap-1" })).toBe(`Analyze my nap on ${DAY} starting at 08:00.`);
  const other = ctxFor(db, undefined, await addUser(db));
  expect(await activityFacts(other, { kind: "nap", id: "nap-1" })).toBeNull();
  expect(await activityFacts(other, night)).toBeNull();
  expect(await activityQuestion(other, { kind: "nap", id: "nap-1" })).toBeNull();
});

it("asks once per activity, even from two tabs a minute apart; new memory asks again", async () => {
  const s = scripted("Your longest sleep this week.");
  const later = { ...ctxFor(db), now: ctxFor(db).now + 60 };
  const [a, b] = await Promise.all([activityTake(ctxFor(db), s.m, defaultTexts, night), activityTake(later, s.m, defaultTexts, night)]);
  expect([a, b]).toEqual(Array(2).fill({ text: "Your longest sleep this week." }));
  expect(s.prompts).toHaveLength(1);
  await addMemory(db, USER, "Works night shifts", DAY);
  await activityTake(ctxFor(db), s.m, defaultTexts, night);
  expect(s.prompts).toHaveLength(2);
  expect(s.prompts[1]).toContain("Works night shifts");
});

it("an empty answer and an error are failures that are not kept; the limit counts only new requests", async () => {
  const ctx = ctxFor(db);
  const s = scripted(" ", Object.assign(new Error("no"), { isRetryable: false }), "Good night.");
  const take = () => activityTake(ctx, s.m, (k) => (k === "workout_glance" ? "Another wording" : defaultTexts(k)), night);
  expect(await take()).toEqual({ problem: "provider" });
  expect(await take()).toEqual({ problem: "provider" });
  expect(await take()).toEqual({ text: "Good night." });
  for (let i = 0; i < PER_MINUTE; i++) expect(await take()).toEqual({ text: "Good night." });
  let limited = 0;
  for (let i = 0; i < PER_MINUTE; i++) if ("problem" in (await activityTake(ctx, scripted("x").m, (k) => `${k}${i}`, night))) limited++;
  expect(limited).toBeGreaterThan(0);
});
