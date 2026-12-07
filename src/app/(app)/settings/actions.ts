"use server";
// Settings actions. Disconnect Google (spec §7.14): revoke every permission at Google and forget the user's grant;
// their stored health data stays on this server. (Change password and delete account are better-auth client calls.)
import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { currentUser, getAuth, SIGNED_OUT } from "@/server/auth";
import { getConfig } from "@/server/config";
import { getDb } from "@/server/db";
import { syncState } from "@/server/db/schema";
import { linkedOidcAccountId, oidcAccountState } from "@/server/oidc";
import { revokeGrant } from "@/server/sources/google/oauth";
import type { ActionResult } from "@/server/actions/journal";

export async function disconnectGoogle(): Promise<ActionResult> {
  const user = await currentUser();
  if (!user) return SIGNED_OUT;
  if (!getConfig().google) return { ok: false, error: "Google is not enabled" };
  const db = getDb();
  try {
    await revokeGrant(db, user.userId);
  } catch {
    return { ok: false, error: "Couldn’t reach Google to remove access. Try again." };
  }
  // The old grant's sync errors (revoked, not linked) no longer describe anything.
  await db.update(syncState).set({ lastError: null }).where(eq(syncState.userId, user.userId));
  revalidatePath("/", "layout");
  return { ok: true, data: undefined };
}

export async function unlinkOidcIdentity(): Promise<ActionResult> {
  const user = await currentUser();
  if (!user) return SIGNED_OUT;
  const config = getConfig();
  if (!config.oidc.enabled) return { ok: false, error: "OpenID Connect is not enabled on this server." };
  const db = getDb();
  const state = await oidcAccountState(db, user.userId, config);
  if (!state?.linked) return { ok: false, error: "There is no linked identity to remove." };
  if (!state.canUnlink) return { ok: false, error: "Set up another usable sign-in method before unlinking this identity." };
  const accountId = await linkedOidcAccountId(db, user.userId, config);
  if (accountId === null) return { ok: false, error: "There is no linked identity to remove." };
  try {
    await getAuth().api.unlinkAccount({ headers: await headers(), body: { accountId: String(accountId) } });
  } catch {
    return { ok: false, error: "Couldn’t unlink this identity. Sign in again and retry." };
  }
  revalidatePath("/settings");
  return { ok: true, data: undefined };
}

/** Add a password as a fallback for an OIDC-linked account that has no credential yet. */
export async function setOidcPassword(newPassword: string): Promise<ActionResult> {
  const user = await currentUser();
  if (!user) return SIGNED_OUT;
  const config = getConfig();
  if (!config.oidc.enabled || !config.oidc.allowPasswordLogin)
    return { ok: false, error: "Password sign-in is disabled on this server." };
  const state = await oidcAccountState(getDb(), user.userId, config);
  if (!state?.linked) return { ok: false, error: "Link your identity before adding a password." };
  if (state.hasPassword) return { ok: false, error: "This account already has a password." };
  if (newPassword.length < 10 || newPassword.length > 128)
    return { ok: false, error: "Use a password between 10 and 128 characters." };
  try {
    await getAuth().api.setPassword({ headers: await headers(), body: { newPassword } });
  } catch {
    return { ok: false, error: "Couldn’t set a password. Sign in again and retry." };
  }
  revalidatePath("/settings");
  return { ok: true, data: undefined };
}
