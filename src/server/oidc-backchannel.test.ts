import { describe, expect, it } from "vitest";
import { session } from "./db/schema";
import { addUser, freshDb } from "./testing";
import { revokeOidcSessions } from "./oidc-backchannel";

describe("targeted OIDC session revocation", () => {
  it("matches issuer, provider, subject and sid, retains legacy and password sessions, and prevents replay", async () => {
    const db = await freshDb();
    const otherUser = await addUser(db);
    const expiresAt = new Date(Date.now() + 60_000);
    const identity = { oidcIssuer: "https://id.example", oidcProviderId: "oidc", oidcSubject: "alice", oidcSid: "sid-1" };
    await db.insert(session).values([
      { token: "matching", userId: 1, expiresAt, ...identity },
      { token: "other-sid", userId: 1, expiresAt, ...identity, oidcSid: "sid-2" },
      { token: "other-subject", userId: otherUser, expiresAt, ...identity, oidcSubject: "bob" },
      { token: "other-issuer", userId: 1, expiresAt, ...identity, oidcIssuer: "https://other.example" },
      { token: "other-provider", userId: 1, expiresAt, ...identity, oidcProviderId: "another" },
      { token: "legacy-or-password", userId: 1, expiresAt },
    ]);
    const logout = { issuer: identity.oidcIssuer, subject: "alice", sid: "sid-1", jti: "one", issuedAt: Math.floor(Date.now() / 1000) };
    expect(await revokeOidcSessions(db, "oidc", logout)).toBe(true);
    expect((await db.select({ token: session.token }).from(session)).map((s) => s.token).sort()).toEqual(["legacy-or-password", "other-issuer", "other-provider", "other-sid", "other-subject"]);
    expect(await revokeOidcSessions(db, "oidc", logout)).toBe(false);
    expect(await revokeOidcSessions(db, "oidc", { ...logout, sid: undefined, jti: "two" })).toBe(true);
    expect((await db.select({ token: session.token }).from(session)).map((s) => s.token).sort()).toEqual(["legacy-or-password", "other-issuer", "other-provider", "other-subject"]);
    expect(await revokeOidcSessions(db, "oidc", { ...logout, subject: undefined, jti: "three" })).toBe(true);
    expect((await db.select({ token: session.token }).from(session)).map((s) => s.token).sort()).toEqual(["legacy-or-password", "other-issuer", "other-provider"]);
  });

  it("accepts one of two concurrent deliveries of the same replay identifier", async () => {
    const db = await freshDb();
    const identity = { issuer: "https://id.example", subject: "alice", jti: "race", issuedAt: Math.floor(Date.now() / 1000) };
    const accepted = await Promise.all([
      revokeOidcSessions(db, "oidc", identity),
      revokeOidcSessions(db, "oidc", identity),
    ]);
    expect(accepted.filter(Boolean)).toHaveLength(1);
  });
});
