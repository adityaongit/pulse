// The schema's two structural promises: the migration applies to an empty Postgres, and every table outside
// better-auth's belongs to a user (a user_id column that cascades when the account is deleted).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { MIGRATIONS, rows, type Db } from "./index";
import * as schema from "./schema";
import { freshDb } from "../testing";

// Auth tables, and the server-wide ones (admin panel): none belongs to one user.
const AUTH = new Set(["user", "session", "account", "verification", "rate_limit", "invites", "server_settings", "coach_prompts", "oidc_logout_replay"]);

describe("schema", () => {
  it("preserves existing Better Auth accounts while adding the identity uniqueness index", async () => {
    const oldMigrations = fs.mkdtempSync(path.join(os.tmpdir(), "pulse-old-migrations-"));
    fs.cpSync(MIGRATIONS, oldMigrations, { recursive: true });
    const journalPath = path.join(oldMigrations, "meta", "_journal.json");
    const journal = JSON.parse(fs.readFileSync(journalPath, "utf8")) as { entries: { tag: string }[] };
    const last = journal.entries.pop()!;
    fs.writeFileSync(journalPath, `${JSON.stringify(journal, null, 2)}\n`);
    fs.rmSync(path.join(oldMigrations, `${last.tag}.sql`));

    try {
      const pg = new PGlite();
      const db = drizzle(pg, { schema }) as unknown as Db;
      await migrate(db as never, { migrationsFolder: oldMigrations });
      const [legacyUser] = await db.insert(schema.user).values({ name: "Legacy account", email: "legacy@pulse.test", emailVerified: true }).returning({ id: schema.user.id });
      await db.insert(schema.account).values({ accountId: String(legacyUser.id), providerId: "credential", userId: legacyUser.id, password: "existing-hash", updatedAt: new Date() });
      await db.execute(sql`insert into session (token, user_id, expires_at, updated_at) values ('legacy-session', ${legacyUser.id}, ${new Date(Date.now() + 60_000)}, now())`);

      // Older OIDC migrations may already have created these structures even though the rebased journal
      // considers the current OIDC migration pending.
      await db.execute(sql`create table oidc_logout_replay (
        issuer text not null,
        jti text not null,
        expires_at timestamp not null,
        constraint oidc_logout_replay_issuer_jti_pk primary key (issuer, jti)
      )`);
      await db.execute(sql`alter table session add column oidc_issuer text`);
      await db.execute(sql`alter table session add column oidc_subject text`);
      await db.execute(sql`alter table session add column oidc_sid text`);
      await db.execute(sql`alter table session add column oidc_provider_id text`);
      await db.execute(sql`create index oidc_logout_replay_expiry_idx on oidc_logout_replay (expires_at)`);
      await db.execute(sql`create index session_oidc_subject_idx on session (oidc_issuer, oidc_provider_id, oidc_subject)`);
      await db.execute(sql`create index session_oidc_sid_idx on session (oidc_issuer, oidc_provider_id, oidc_sid)`);

      await migrate(db as never, { migrationsFolder: MIGRATIONS });
      expect(await db.select({ id: schema.account.id }).from(schema.account).where(sql`${schema.account.userId} = ${legacyUser.id}`)).toHaveLength(1);
      expect(await db.select({ issuer: schema.session.oidcIssuer, subject: schema.session.oidcSubject, sid: schema.session.oidcSid })
        .from(schema.session).where(sql`${schema.session.userId} = ${legacyUser.id}`)).toEqual([{ issuer: null, subject: null, sid: null }]);
      await expect(db.insert(schema.account).values({
        accountId: String(legacyUser.id),
        providerId: "credential",
        userId: legacyUser.id,
        password: "duplicate-hash",
        updatedAt: new Date(),
      })).rejects.toThrow();
    } finally {
      fs.rmSync(oldMigrations, { recursive: true, force: true });
    }
  });

  it("every data table has user_id, first in its primary key, cascading from user", async () => {
    const db = await freshDb({ install: false });
    const tables = (await rows<{ t: string }>(db, sql`select table_name t from information_schema.tables where table_schema = 'public' order by 1`)).map((r) => r.t);
    const data = tables.filter((t) => !AUTH.has(t));
    expect(data.length).toBeGreaterThan(15);
    const fks = await rows<{ t: string; rule: string }>(
      db,
      sql`select tc.table_name t, rc.delete_rule rule
          from information_schema.table_constraints tc
          join information_schema.key_column_usage k on k.constraint_name = tc.constraint_name
          join information_schema.referential_constraints rc on rc.constraint_name = tc.constraint_name
          join information_schema.constraint_column_usage cu on cu.constraint_name = tc.constraint_name
          where tc.constraint_type = 'FOREIGN KEY' and k.column_name = 'user_id' and cu.table_name = 'user'`,
    );
    const cascading = new Set(fks.filter((f) => f.rule === "CASCADE").map((f) => f.t));
    expect(data.filter((t) => !cascading.has(t))).toEqual([]);
    const pkFirst = await rows<{ t: string; c: string }>(
      db,
      sql`select tc.table_name t, k.column_name c from information_schema.table_constraints tc
          join information_schema.key_column_usage k on k.constraint_name = tc.constraint_name
          where tc.constraint_type = 'PRIMARY KEY' and k.ordinal_position = 1`,
    );
    const firstCol = new Map(pkFirst.map((r) => [r.t, r.c]));
    // raw_payloads keys on a serial id; its dedupe unique starts with user_id.
    expect(data.filter((t) => t !== "raw_payloads" && firstCol.get(t) !== "user_id")).toEqual([]);
  });
});
