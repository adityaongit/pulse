import { createHash } from "node:crypto";
import { and, eq, lt } from "drizzle-orm";
import type { Db } from "./db";
import { oidcLogoutReplay, session } from "./db/schema";
import type { LogoutIdentity } from "./oidc-logout-token";

/** Record the jti and revoke matching sessions atomically; both claims must match when both are supplied. */
export async function revokeOidcSessions(db: Db, providerId: string, identity: LogoutIdentity): Promise<boolean> {
  if (!identity.subject && !identity.sid) throw new Error("Missing logout identity");
  return db.transaction(async (tx) => {
    await tx.delete(oidcLogoutReplay).where(lt(oidcLogoutReplay.expiresAt, new Date()));
    const inserted = await tx.insert(oidcLogoutReplay).values({
      issuer: identity.issuer,
      jti: createHash("sha256").update(identity.jti).digest("hex"),
      // The verifier accepts up to five minutes of age plus one minute of clock skew.
      expiresAt: new Date((identity.issuedAt + 361) * 1000),
    }).onConflictDoNothing().returning({ jti: oidcLogoutReplay.jti });
    if (inserted.length === 0) return false;
    await tx.delete(session).where(and(
      eq(session.oidcIssuer, identity.issuer),
      eq(session.oidcProviderId, providerId),
      ...(identity.subject ? [eq(session.oidcSubject, identity.subject)] : []),
      ...(identity.sid ? [eq(session.oidcSid, identity.sid)] : []),
    ));
    return true;
  });
}
