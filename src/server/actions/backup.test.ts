// The restore action on a temp database: its own session check, the size caps, and that a bad file changes nothing.
import { gzipSync } from "node:zlib";
import { beforeEach, expect, it, vi } from "vitest";
import { BACKUP_MAX_BYTES, BACKUP_MAX_GZIP_BYTES, TOO_BIG } from "@/lib/backup";
import type { Db } from "../db";
import { journalNotes } from "../db/schema";
import { saveProfile } from "../profile";
import { freshDb, TZ, USER } from "../testing";
import { restoreBackupAction } from "./backup";

const h = vi.hoisted(() => ({ db: undefined as unknown, user: null as unknown, sync: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("../db", async (orig) => ({ ...(await orig<object>()), getDb: () => h.db as Db }));
vi.mock("../auth", async (orig) => ({ ...(await orig<object>()), currentUser: async () => h.user }));
vi.mock("../worker", async (orig) => ({ ...(await orig<object>()), requestSync: h.sync }));

const form = (bytes: Uint8Array<ArrayBuffer>) => {
  const f = new FormData();
  f.set("file", new File([bytes], "backup.json.gz"));
  return f;
};
const gz = (text: string) => form(new Uint8Array(gzipSync(text)));
const file = JSON.stringify({ app: "pulse", kind: "backup", version: 1, prefs: {}, notes: [{ day: "2026-10-01", text: "Hello" }] });
let db: Db;

beforeEach(async () => {
  db = h.db = await freshDb();
  h.user = { userId: USER };
  h.sync.mockClear();
  await saveProfile(db, USER, { birthDate: "1990-01-01", sex: "male", maxHr: null, heightCm: null, timeZone: TZ });
});

it("restores for the session's user and wakes the worker", async () => {
  expect(await restoreBackupAction(gz(file))).toEqual({ ok: true, data: { skipped: 0, recorded: 0 } });
  expect(await db.select().from(journalNotes)).toEqual([{ userId: USER, day: "2026-10-01", text: "Hello" }]);
  expect(h.sync).toHaveBeenCalledWith({ userId: USER, force: true });
});

it("refuses the signed out, other files, and files past either cap", async () => {
  h.user = null;
  expect((await restoreBackupAction(gz(file))).ok).toBe(false);
  h.user = { userId: USER };
  const NOT = { ok: false, error: "That file is not a Pulse backup." };
  expect(await restoreBackupAction(form(new TextEncoder().encode(file)))).toEqual(NOT); // not gzipped
  expect(await restoreBackupAction(gz("{}"))).toEqual(NOT);
  expect(await restoreBackupAction(form(new Uint8Array(BACKUP_MAX_GZIP_BYTES + 1)))).toEqual({ ok: false, error: TOO_BIG });
  // A small file that unpacks to more than Pulse reads.
  expect(await restoreBackupAction(gz(" ".repeat(BACKUP_MAX_BYTES + 1)))).toEqual({ ok: false, error: TOO_BIG });
  expect(await db.select().from(journalNotes)).toEqual([]);
  expect(h.sync).not.toHaveBeenCalled();
});

it("changes nothing when a write fails halfway", async () => {
  // Postgres refuses this key's NUL, after the note went in.
  const bad = JSON.stringify({ ...JSON.parse(file), prefs: { goals: { "a\0b": 1 } } });
  expect(await restoreBackupAction(gz(bad))).toEqual({ ok: false, error: "Couldn’t restore the backup. Nothing was changed." });
  expect(await db.select().from(journalNotes)).toEqual([]);
});
