import { expect, it } from "vitest";
import { z } from "zod";
import { user } from "./db/schema";
import { getPref, setPref } from "./prefs";
import { seeded, USER } from "./testing";

const Schema = z.object({ kcal: z.number() });

it("keeps a value per user and key, and falls back when it is missing or damaged", async () => {
  const db = await seeded();
  const read = (id: number) => getPref(db, id, "nutrition_targets", Schema, { kcal: 0 });
  await db.insert(user).values({ id: 77, name: "Other", email: "other@pulse.test", emailVerified: true, username: "other" });
  await setPref(db, USER, "nutrition_targets", { kcal: 2000 });
  expect(await read(USER)).toEqual({ kcal: 2000 });
  expect(await read(77)).toEqual({ kcal: 0 });
  await setPref(db, USER, "nutrition_targets", { kcal: "many" });
  expect(await read(USER)).toEqual({ kcal: 0 });
  await setPref(db, USER, "nutrition_targets", null);
  expect(await read(USER)).toEqual({ kcal: 0 });
});
