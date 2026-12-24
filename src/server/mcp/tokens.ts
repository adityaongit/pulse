// Personal access tokens for the MCP endpoint (/api/mcp). A token is `pulse_` plus 32 random bytes; only its SHA-256 is
// stored, so a leaked database can't be replayed, and the token itself is shown once, when it is made. Every token
// belongs to one user and resolves to exactly that user.
import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, gt, sql } from "drizzle-orm";
import type { Db } from "../db";
import { mcpOAuthGrants, mcpTokens } from "../db/schema";

export const TOKEN_PREFIX = "pulse_";
export const MAX_NAME = 60;
/** Tokens one person can hold at once. */
export const MAX_TOKENS = 10;
/** A token nobody has used for this long is refused, so a forgotten one does not stay a way in. */
export const UNUSED_DAYS = 90;
export type TokenRow = { id: number; name: string; createdAt: number; lastUsedAt: number | null };

const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");
const nowSeconds = () => Math.floor(Date.now() / 1000);

/** Makes a token for `userId` and returns it: the only time it exists in the clear. */
export async function createToken(db: Db, userId: number, name: string): Promise<string> {
  const token = `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  await db.insert(mcpTokens).values({ userId, name, tokenHash: hashOf(token), createdAt: nowSeconds() });
  return token;
}

export async function listTokens(db: Db, userId: number): Promise<TokenRow[]> {
  return db
    .select({ id: mcpTokens.id, name: mcpTokens.name, createdAt: mcpTokens.createdAt, lastUsedAt: mcpTokens.lastUsedAt })
    .from(mcpTokens)
    .where(eq(mcpTokens.userId, userId))
    .orderBy(desc(mcpTokens.createdAt), desc(mcpTokens.id));
}

/** Deletes one of the user's own tokens; the agent holding it is refused from its next request. */
export async function revokeToken(db: Db, userId: number, id: number): Promise<void> {
  await db.delete(mcpTokens).where(and(eq(mcpTokens.userId, userId), eq(mcpTokens.id, id)));
}

/** Drops every token and OAuth connection of an account, as a new password or "sign out everywhere" does. */
export async function revokeAgents(db: Db, userId: number): Promise<void> {
  await db.delete(mcpTokens).where(eq(mcpTokens.userId, userId));
  await db.delete(mcpOAuthGrants).where(eq(mcpOAuthGrants.userId, userId));
}

/** The user of the personal token in `Authorization: Bearer`, for the read-only exports. Never read from the URL, which ends up in logs. */
export async function userForBearer(db: Db, req: Request): Promise<{ userId: number } | null> {
  const token = /^Bearer (\S+)$/i.exec(req.headers.get("authorization") ?? "")?.[1];
  const userId = token?.startsWith(TOKEN_PREFIX) ? await userForToken(db, token) : null;
  return userId === null ? null : { userId };
}

/** The user a token belongs to, or null for an unknown or long unused one. Stamps `last_used_at` in the same statement. */
export async function userForToken(db: Db, token: string): Promise<number | null> {
  const [row] = await db.update(mcpTokens).set({ lastUsedAt: nowSeconds() }).where(and(eq(mcpTokens.tokenHash, hashOf(token)), gt(sql`coalesce(${mcpTokens.lastUsedAt}, ${mcpTokens.createdAt})`, nowSeconds() - UNUSED_DAYS * 86_400))).returning({ userId: mcpTokens.userId });
  return row?.userId ?? null;
}
