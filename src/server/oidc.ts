import { and, eq, inArray, or } from "drizzle-orm";
import type { Config } from "./config";
import type { Db } from "./db";
import * as schema from "./db/schema";
import { userCount } from "./admin";

function identityIssuer(accountId: string): string | null {
  try {
    const identity: unknown = JSON.parse(accountId);
    return Array.isArray(identity) && typeof identity[0] === "string" && typeof identity[1] === "string" && identity[1].length > 0
      ? identity[0]
      : null;
  } catch {
    return null;
  }
}

export type OidcAccountState = {
  providerId: string;
  providerName: string;
  linked: boolean;
  canUnlink: boolean;
  passwordEnabled: boolean;
  hasPassword: boolean;
};

export async function linkedOidcAccountId(db: Db, userId: number, config: Config): Promise<number | null> {
  const oidc = config.oidc;
  if (!oidc.enabled || !oidc.issuerUrl) return null;
  const rows = await db
    .select({ id: schema.account.id, accountId: schema.account.accountId })
    .from(schema.account)
    .where(and(eq(schema.account.userId, userId), eq(schema.account.providerId, oidc.providerId)));
  return rows.find((row) => identityIssuer(row.accountId) === oidc.issuerUrl)?.id ?? null;
}

/** Whether this user's current OIDC identity is linked and whether another sign-in method remains usable. */
export async function oidcAccountState(db: Db, userId: number, config: Config): Promise<OidcAccountState | null> {
  const oidc = config.oidc;
  if (!oidc.enabled || !oidc.issuerUrl) return null;
  const rows = await db
    .select({ id: schema.account.id, accountId: schema.account.accountId, providerId: schema.account.providerId, password: schema.account.password })
    .from(schema.account)
    .where(eq(schema.account.userId, userId));
  const linkedRows = rows.filter((row) => row.providerId === oidc.providerId && identityIssuer(row.accountId) === oidc.issuerUrl);
  const hasPassword = rows.some((row) => row.providerId === "credential" && !!row.password);
  const canUnlink = linkedRows.length > 0 && (
    linkedRows.length > 1 ||
    (oidc.allowPasswordLogin && hasPassword)
  );
  return {
    providerId: oidc.providerId,
    providerName: oidc.providerName,
    linked: linkedRows.length > 0,
    canUnlink,
    passwordEnabled: oidc.allowPasswordLogin,
    hasPassword,
  };
}

/** Refuse an OIDC-only boot when an existing Pulse administrator has not linked the configured issuer. */
export async function assertOidcAdminAccess(db: Db, config: Config): Promise<void> {
  const oidc = config.oidc;
  if (!oidc.enabled || oidc.allowPasswordLogin) return;
  const totalUsers = await userCount(db);
  if (totalUsers === 0) {
    if (config.adminEmails.length === 0)
      throw new Error("OIDC_ALLOW_PASSWORD_LOGIN=false needs ADMIN_EMAILS on an empty database so the first administrator can be created through the verified OIDC flow.");
    return;
  }

  const adminFilter = config.adminEmails.length
    ? or(eq(schema.user.role, "admin"), inArray(schema.user.email, config.adminEmails))
    : eq(schema.user.role, "admin");
  const admins = await db.select({ id: schema.user.id }).from(schema.user).where(adminFilter);
  if (admins.length === 0) return;

  const ids = admins.map((admin) => admin.id);
  const links = await db
    .select({ userId: schema.account.userId, accountId: schema.account.accountId })
    .from(schema.account)
    .where(and(eq(schema.account.providerId, oidc.providerId), inArray(schema.account.userId, ids)));
  const linkedUsers = new Set(links.filter((link) => identityIssuer(link.accountId) === oidc.issuerUrl).map((link) => link.userId));
  if (ids.some((id) => !linkedUsers.has(id))) {
    throw new Error(
      `OIDC_ALLOW_PASSWORD_LOGIN=false is unsafe: every existing administrator must first link ${oidc.providerName} in Settings. Temporarily set OIDC_ALLOW_PASSWORD_LOGIN=true, restart, sign in and link the identity, then disable password login again.`,
    );
  }
}
