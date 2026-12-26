import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import { HOME_MODULES, resolveLayout } from "@/lib/homeLayout";
import type { Db } from "../db";
import { userPrefs } from "../db/schema";
import { homeLayout, journalHidden } from "../queries/home";
import { addUser, freshDb, USER } from "../testing";
import { saveHomeLayout, setJournalHidden } from "./home";

const ME = { userId: USER, email: "me@example.com", name: "Me", username: "me", image: null };
const h = vi.hoisted(() => ({ db: undefined as unknown, revalidate: vi.fn(), user: null as unknown }));
vi.mock("../auth", async (orig) => ({ ...(await orig<object>()), currentUser: async () => h.user }));
vi.mock("next/cache", () => ({ revalidatePath: h.revalidate }));
vi.mock("../db", async (orig) => ({ ...(await orig<object>()), getDb: () => h.db as Db }));

let db: Db;
let other: number;
beforeAll(async () => {
  db = h.db = await freshDb();
  other = await addUser(db);
});
beforeEach(async () => {
  await db.delete(userPrefs);
  h.user = ME;
});

it("signed out, nothing is stored", async () => {
  h.user = null;
  expect(await saveHomeLayout({ order: ["energy"], hidden: [] })).toMatchObject({ ok: false });
  expect(await setJournalHidden(true)).toMatchObject({ ok: false });
  expect(await db.select().from(userPrefs)).toEqual([]);
});

it("saves the layout for that user only, drops unknown sections and stores the default as nothing", async () => {
  const order = [...HOME_MODULES].reverse();
  expect(await saveHomeLayout({ order: ["someday", ...order] as never, hidden: ["energy"] })).toEqual({ ok: true, data: undefined });
  expect(await homeLayout(db, USER)).toEqual({ order, hidden: ["energy"] });
  expect(await homeLayout(db, other)).toEqual(resolveLayout(null));
  await saveHomeLayout({ order: [...HOME_MODULES], hidden: [] });
  expect(await db.select().from(userPrefs)).toEqual([]);
});

it("hides and shows the Journal for that user only, and refuses anything but on or off", async () => {
  await setJournalHidden(true);
  expect([await journalHidden(db, USER), await journalHidden(db, other)]).toEqual([true, false]);
  expect(await setJournalHidden("yes" as never)).toMatchObject({ ok: false });
  await setJournalHidden(false);
  expect(await journalHidden(db, USER)).toBe(false);
  expect(h.revalidate).toHaveBeenCalledWith("/", "layout");
});
