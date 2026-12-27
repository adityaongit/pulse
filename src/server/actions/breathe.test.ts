import { beforeEach, expect, it, vi } from "vitest";
import { getBreatheLog, type BreatheSession } from "../breathe";
import type { Db } from "../db";
import { setPref } from "../prefs";
import { addUser, freshDb, USER } from "../testing";
import { saveBreatheSession } from "./breathe";

const h = vi.hoisted(() => ({ db: undefined as unknown, user: null as unknown }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("../auth", async (orig) => ({ ...(await orig<object>()), currentUser: async () => h.user }));
vi.mock("../db", async (orig) => ({ ...(await orig<object>()), getDb: () => h.db as Db }));

let db: Db;
const session = (at: number, over: Partial<BreatheSession> = {}): BreatheSession => ({ at, protocol: "box", ms: 64_000, completed: true, hrStart: 72, hrEnd: 64, ...over });
beforeEach(async () => {
  db = h.db = await freshDb();
  h.user = { userId: USER, email: "me@example.com", name: "Me", username: "me", image: null };
});

it("keeps the newest 50 sessions, one per start, for this person only", async () => {
  const other = await addUser(db);
  for (let i = 1; i <= 52; i++) expect(await saveBreatheSession(session(i))).toMatchObject({ ok: true });
  await saveBreatheSession(session(52, { completed: false }));
  const log = await getBreatheLog(db, USER);
  expect([log.length, log[0], log[49].at]).toEqual([50, session(52, { completed: false }), 3]);
  expect(await getBreatheLog(db, other)).toEqual([]);
});

it("refuses a short, future or malformed session and a signed-out caller; a damaged log reads as empty", async () => {
  expect(await saveBreatheSession(session(1, { ms: 29_999 }))).toMatchObject({ ok: false });
  expect(await saveBreatheSession(session(Date.now() + 60_000))).toMatchObject({ ok: false });
  expect(await saveBreatheSession(session(1, { protocol: "nope" as never }))).toMatchObject({ ok: false });
  h.user = null;
  expect(await saveBreatheSession(session(1))).toMatchObject({ ok: false });
  expect(await getBreatheLog(db, USER)).toEqual([]);
  await setPref(db, USER, "breathe_log", [{ at: "x" }]);
  expect(await getBreatheLog(db, USER)).toEqual([]);
});
