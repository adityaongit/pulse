// Accounts and sessions (better-auth on Postgres through the Drizzle adapter). People sign up with a name, a username
// and an email (with an admin's invite link while sign-up is invite-only), then sign in with the username or the email.
// Pages, Server Actions and route handlers each look the session up themselves: the proxy only checks that a session
// cookie exists.
import { revokeAgents } from "./mcp/tokens";
import { betterAuth } from "better-auth";
import { APIError, addOAuthServerContext, createAuthMiddleware, getOAuthState, getSessionFromCtx } from "better-auth/api";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { nextCookies } from "better-auth/next-js";
import { genericOAuth, username } from "better-auth/plugins";
import { and, eq } from "drizzle-orm";
import { decodeJwt, decodeProtectedHeader } from "jose";
import { z } from "zod";
import { headers } from "next/headers";
import { cache } from "react";
import { claimInvite, inviteUsedBy, inviteValid, isOwnerEmail, signupMode, userCount } from "./admin";
import { getConfig } from "./config";
import { type Db, getDb } from "./db";
import * as schema from "./db/schema";
import { DEMO_EMAIL, DEMO_SECRET } from "./demo";
import { ensureDefaultTags } from "./journalTags";
import { revokeGrant } from "./sources/google/oauth";
import { fetchOidcUserInfo, getOidcDiscoveryState, oidcDiscoveryUrl } from "./oidc-discovery";
import { INVITE_HEADER } from "@/lib/auth-constants";
import { safeInternalPath } from "@/lib/internal-redirect";

export const MIN_PASSWORD = 10;
export const MAX_PASSWORD = 128;
export const USERNAME_RE = /^[a-z0-9_.]{3,30}$/;
/** The sign-up form sends the invite token in this header (the sign-up body has a fixed shape). */
export { INVITE_HEADER };

const DEMO_LOCKED = new Set(["/change-password", "/change-email", "/update-user", "/delete-user", "/revoke-session", "/revoke-sessions", "/revoke-other-sessions"]);

// Request-local OAuth state objects bind verified claims to the session created by the same callback.
// A WeakMap avoids trusting client-controlled state fields and does not retain completed requests.
const oidcCallbackIdentity = new WeakMap<object, { issuer: string; subject: string; sid: string | null; providerId: string }>();

function createAuth(db: Db) {
  const cfg = getConfig();
  const discoveryState = getOidcDiscoveryState();
  const discovery = discoveryState?.status === "valid" ? discoveryState.metadata : null;
  const oidc = genericOAuth({
        config: cfg.oidc.enabled && discovery
          ? [
          {
            providerId: cfg.oidc.providerId,
            name: cfg.oidc.providerName,
            discoveryUrl: oidcDiscoveryUrl(cfg.oidc.issuerUrl!),
            authorizationUrl: discovery.authorizationUrl,
            tokenUrl: discovery.tokenUrl,
            userInfoUrl: discovery.userInfoUrl,
            authentication: discovery.authentication,
            clientId: cfg.oidc.clientId!,
            clientSecret: cfg.oidc.clientSecret!,
            scopes: cfg.oidc.scopes,
            pkce: true,
            disableIdTokenNonceBinding: false,
            requireIdTokenVerification: true,
            // Auto-provisioned identities may register through sign-in; otherwise only the explicit
            // sign-up page may request registration. The validation gate below still enforces Pulse's
            // open/invite/closed policy before Better Auth creates an account.
            disableImplicitSignUp: !cfg.oidc.autoProvision,
            disableProviderLogout: true,
            accountSubject: ({ profile }) => {
              if (typeof profile.sub !== "string" || !profile.sub.trim()) throw new Error("OIDC subject is missing");
              // OIDC subjects are unique only within an issuer. Keep the configured issuer in the
              // Better Auth account key so changing the issuer cannot silently reuse an old identity.
              return JSON.stringify([cfg.oidc.issuerUrl, profile.sub]);
            },
            getUserInfo: async (tokens) => {
              if (!tokens.idToken) return null;
              let claims: ReturnType<typeof decodeJwt>;
              try {
                // Generic OAuth verifies the signature, issuer, audience, expiry and nonce before
                // calling this mapper. Decode only to read those already-verified claims.
                const header = decodeProtectedHeader(tokens.idToken);
                if (!discovery?.signingAlgorithms.includes(String(header.alg))) return null;
                claims = decodeJwt(tokens.idToken);
              } catch {
                return null;
              }
              const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
              if (
                claims.iss !== cfg.oidc.issuerUrl ||
                typeof claims.sub !== "string" || !claims.sub.trim() ||
                !audiences.includes(cfg.oidc.clientId!) ||
                (audiences.length > 1 && claims.azp !== cfg.oidc.clientId) ||
                (claims.azp !== undefined && claims.azp !== cfg.oidc.clientId)
              ) return null;

              // OIDC providers may return email/profile claims from UserInfo rather than duplicating
              // them in the ID token. The endpoint came from the validated discovery document; OIDC
              // requires its subject to match the verified ID token before any claims are accepted.
              const userInfo = discovery?.userInfoUrl && tokens.accessToken
                ? await fetchOidcUserInfo(discovery.userInfoUrl, tokens.accessToken)
                : null;
              if (userInfo && userInfo.sub !== claims.sub) return null;
              const email = userInfo?.email ?? claims.email;
              const emailVerified = typeof userInfo?.email_verified === "boolean"
                ? userInfo.email_verified
                : claims.email_verified;
              if (typeof email !== "string" || !z.email().safeParse(email).success) return null;

              const profileName = typeof userInfo?.name === "string" && userInfo.name.trim()
                ? userInfo.name
                : claims.name;
              const preferredUsername = typeof userInfo?.preferred_username === "string" && userInfo.preferred_username.trim()
                ? userInfo.preferred_username
                : claims.preferred_username;
              const name = typeof profileName === "string" && profileName.trim()
                ? profileName.trim()
                : typeof preferredUsername === "string" && preferredUsername.trim()
                  ? preferredUsername.trim()
                  : email;
              let image: string | undefined;
              const picture = typeof userInfo?.picture === "string" ? userInfo.picture : claims.picture;
              if (typeof picture === "string") {
                try {
                  if (new URL(picture).protocol === "https:") image = picture;
                } catch {
                  // An invalid or non-HTTPS profile image is omitted.
                }
              }
              if (claims.sid !== undefined && (typeof claims.sid !== "string" || !claims.sid.trim() || claims.sid.length > 2048)) return null;
              const oauthState = await getOAuthState();
              if (!oauthState) return null;
              oidcCallbackIdentity.set(oauthState, { issuer: cfg.oidc.issuerUrl!, subject: claims.sub, sid: typeof claims.sid === "string" ? claims.sid : null, providerId: cfg.oidc.providerId });
              return {
                id: claims.sub,
                sub: claims.sub,
                iss: claims.iss,
                aud: claims.aud,
                azp: claims.azp,
                email,
                email_verified: emailVerified,
                emailVerified: emailVerified === true,
                name,
                image,
              };
            },
          },
        ]
          : [],
      });
  return betterAuth({
    database: drizzleAdapter(db, { provider: "pg", schema }),
    // A demo instance holds only generated data, so a fixed secret is fine there; a real one must set its own
    // (config.ts refuses to start in production without it).
    secret: cfg.authSecret ?? (cfg.dataSource === "google" ? undefined : DEMO_SECRET),
    ...(cfg.appUrl && { baseURL: cfg.appUrl, trustedOrigins: [cfg.appUrl] }),
    account: {
      accountLinking: {
        // Matching email addresses never link identities. Linking is initiated from account settings
        // by a signed-in user and bound to that user's Better Auth session.
        disableImplicitLinking: true,
        allowDifferentEmails: true,
        trustedProviders: cfg.oidc.enabled ? [cfg.oidc.providerId] : [],
        allowUnlinkingAll: false,
        updateUserInfoOnLink: false,
      },
    },
    emailAndPassword: {
      enabled: cfg.dataSource !== "google" || cfg.oidc.allowPasswordLogin,
      minPasswordLength: MIN_PASSWORD,
      maxPasswordLength: MAX_PASSWORD,
      // A demo instance has one shared demo user and no sign-up. A real one asks signupMode (admin panel) per sign-up.
      disableSignUp: cfg.dataSource !== "google",
      autoSignIn: true,
      revokeSessionsOnPasswordReset: true,
    },
    user: {
      validateUserInfo: async ({ user, source }) => {
        if (source.method !== "oauth" || source.oauth?.providerId !== cfg.oidc.providerId || !cfg.oidc.enabled) return;
        const profile = source.oauth.profile ?? {};
        const email = typeof user.email === "string" ? user.email.toLowerCase() : "";
        if (
          profile.iss !== cfg.oidc.issuerUrl ||
          typeof profile.sub !== "string" || !profile.sub.trim() ||
          !email || !z.email().safeParse(email).success
        ) return { error: "OIDC_IDENTITY_INVALID", errorDescription: "The identity provider returned an invalid account profile." };

        // Email is never used to bind an existing account. Require the provider to verify it only
        // when an OIDC identity is linked, or when it claims an allowlisted owner address.
        const emailVerified = profile.email_verified === true;
        if (!emailVerified)
          return { error: "OIDC_EMAIL_UNVERIFIED", errorDescription: "Verify this email with your identity provider before using it with Pulse." };

        if (source.action !== "create-user") return;
        const firstAccount = (await userCount(db)) === 0;
        if (isOwnerEmail(email)) {
          if (!emailVerified)
            return { error: "OIDC_OWNER_EMAIL_UNVERIFIED", errorDescription: "The identity provider must verify the configured administrator email." };
          if (firstAccount) return; // the existing first-owner registration path
          return { error: "OWNER_EMAIL_RESERVED", errorDescription: "This email is reserved for an administrator of this server." };
        }
        if (!cfg.oidc.autoProvision)
          return { error: "OIDC_PROVISIONING_DISABLED", errorDescription: "This Pulse account has not linked an identity. Sign in with an existing method and link it in Settings." };

        const mode = await signupMode(db);
        if (mode === "closed")
          return { error: "EMAIL_PASSWORD_SIGN_UP_DISABLED", errorDescription: "Sign-up is closed on this server." };
        if (mode === "invite") {
          const state = await getOAuthState();
          const serverContext = state?.serverContext;
          const token = serverContext?.pulseOidcProvider === cfg.oidc.providerId && typeof serverContext.pulseInviteToken === "string"
            ? serverContext.pulseInviteToken
            : null;
          if (!token || !(await inviteValid(db, token)))
            return { error: "INVITE_INVALID", errorDescription: "Use a current Pulse invitation to create an account." };
        }
      },
      deleteUser: {
        enabled: true,
        // Revoke at Google first (as Disconnect does): the cascade only forgets the token, it stays valid there.
        // A network failure throws, so the account stays and the person can retry.
        beforeDelete: async (u) => {
          await revokeGrant(db, Number(u.id));
        },
      },
    },
    // The shared demo account's password is public: visitors must not change it, delete it or end each other's sessions.
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (
          cfg.dataSource === "google" &&
          !cfg.oidc.allowPasswordLogin &&
          (ctx.path === "/sign-in/email" || ctx.path === "/sign-in/username")
        ) throw new APIError("FORBIDDEN", { message: "Password sign-in is disabled on this server.", code: "PASSWORD_SIGN_IN_DISABLED" });
        if (
          cfg.oidc.enabled &&
          (ctx.path === "/sign-in/social" || ctx.path === "/link-social") &&
          ctx.body?.provider === cfg.oidc.providerId
        ) {
          const baseUrl = cfg.appUrl ?? ctx.context.baseURL;
          if (
            !safeOidcRedirect(ctx.body.callbackURL, baseUrl, false) ||
            !safeOidcRedirect(ctx.body.newUserCallbackURL, baseUrl, false) ||
            !safeOidcRedirect(ctx.body.errorCallbackURL, baseUrl, true)
          ) throw new APIError("BAD_REQUEST", { message: "OIDC redirect URLs must stay on this Pulse server.", code: "INVALID_OIDC_REDIRECT" });
        }
        if (
          cfg.oidc.enabled &&
          ctx.path === "/sign-in/social" &&
          ctx.body?.provider === cfg.oidc.providerId
        ) {
          const token = ctx.headers?.get(INVITE_HEADER);
          const serverContext: Record<string, unknown> = { pulseOidcProvider: cfg.oidc.providerId };
          if (token && await inviteValid(db, token)) serverContext.pulseInviteToken = token;
          await addOAuthServerContext(serverContext);
        }
        if (!DEMO_LOCKED.has(ctx.path)) return;
        if ((await getSessionFromCtx(ctx))?.user.email === DEMO_EMAIL)
          throw new APIError("FORBIDDEN", { message: "The demo account can't be changed.", code: "DEMO_LOCKED" });
      }),
      // A new password also disconnects agents (MCP), as it ends the other sessions: whoever knew the old one may hold a token.
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/change-password" || ctx.context.returned instanceof Error) return;
        const id = Number((ctx.context.newSession ?? ctx.context.session)?.user.id);
        if (id) await revokeAgents(db, id);
      }),
    },
    databaseHooks: {
      session: {
        create: {
          before: async (s, ctx) => {
            if (!cfg.oidc.enabled || ctx?.path !== "/callback/:id" || ctx.params?.id !== cfg.oidc.providerId) return;
            const state = await getOAuthState();
            const identity = state && oidcCallbackIdentity.get(state);
            if (!identity) throw new APIError("UNAUTHORIZED", { message: "OIDC session identity is unavailable." });
            return { data: { ...s, oidcIssuer: identity.issuer, oidcSubject: identity.subject, oidcSid: identity.sid, oidcProviderId: identity.providerId } };
          },
        },
      },
      account: {
        delete: {
          // Serialize unlinking on the user row. This also strengthens Better Auth's last-account
          // check: a credential row is not usable while password sign-in is disabled, and two
          // parallel unlink requests cannot each remove the other's fallback method.
          before: async (a) => {
            if (!cfg.oidc.enabled) return;
            await db.transaction(async (tx) => {
              const userId = Number(a.userId);
              const accountId = Number(a.id);
              await tx.select({ id: schema.user.id }).from(schema.user).where(eq(schema.user.id, userId)).for("update");
              const rows = await tx
                .select({ id: schema.account.id, accountId: schema.account.accountId, providerId: schema.account.providerId, password: schema.account.password })
                .from(schema.account)
                .where(eq(schema.account.userId, userId));
              const target = rows.find((row) => row.id === accountId);
              if (!target)
                throw new APIError("BAD_REQUEST", { message: "The sign-in method no longer exists.", code: "ACCOUNT_NOT_FOUND" });
              const hasAlternative = rows.some((row) => {
                if (row.id === accountId) return false;
                if (row.providerId === "credential") return cfg.oidc.allowPasswordLogin && !!row.password;
                if (row.providerId !== cfg.oidc.providerId) return false;
                try {
                  const identity: unknown = JSON.parse(row.accountId);
                  return Array.isArray(identity) && identity[0] === cfg.oidc.issuerUrl && typeof identity[1] === "string" && !!identity[1];
                } catch {
                  return false;
                }
              });
              if (!hasAlternative)
                throw new APIError("FORBIDDEN", { message: "Keep another usable sign-in method before unlinking this account.", code: "LAST_AUTH_METHOD" });
              await tx.delete(schema.account).where(and(eq(schema.account.id, accountId), eq(schema.account.userId, userId)));
            });
            // The account row was removed in the locked transaction above.
            return false;
          },
        },
      },
      user: {
        create: {
          // The sign-up mode, checked as the account is about to be made (after better-auth's own checks), for every
          // caller, HTTP or not:
          // - An ADMIN_EMAILS address may sign up only while the server has no accounts: that is how the owner
          //   starts a new server, right after deploying (docs/setup.md). Emails aren't verified, so later it is
          //   refused outright; otherwise anyone could claim a listed address that has no account yet and become an
          //   owner. A later owner signs up like anyone, then is added to ADMIN_EMAILS.
          // - closed: nobody else.
          // - invite: an unused invite link in the x-pulse-invite header.
          before: async (u, ctx) => {
            if (isOwnerEmail(u.email)) {
              if ((await userCount(db)) === 0) return;
              throw new APIError("FORBIDDEN", { message: "This email is reserved for an admin of this server.", code: "OWNER_EMAIL_RESERVED" });
            }
            const mode = await signupMode(db);
            if (mode === "closed") throw new APIError("BAD_REQUEST", { message: "Sign-up is closed on this server.", code: "EMAIL_PASSWORD_SIGN_UP_DISABLED" });
            if (mode === "open") return;
            const token = await inviteTokenFromContext(ctx);
            if (!token || !(await claimInvite(db, token)))
              throw new APIError("FORBIDDEN", { message: "This invite link is used, expired or revoked.", code: "INVITE_INVALID" });
          },
          // A new account starts with the default journal behaviours; its data rows go with it on delete (FK cascade).
          after: async (u, ctx) => {
            const id = Number(u.id);
            await ensureDefaultTags(db, id);
            const token = await inviteTokenFromContext(ctx);
            if (token) await inviteUsedBy(db, token, id); // only an invite this sign-up claimed (usedBy still null)
          },
        },
      },
    },
    // No cookie cache: every request checks the session row (one indexed lookup), so a sign-out, password change or
    // deleted account takes effect at once on every device.
    session: {
      expiresIn: 30 * 86_400, updateAge: 86_400,
      additionalFields: {
        oidcIssuer: { type: "string", required: false, input: false, returned: false },
        oidcSubject: { type: "string", required: false, input: false, returned: false },
        oidcSid: { type: "string", required: false, input: false, returned: false },
        oidcProviderId: { type: "string", required: false, input: false, returned: false },
      },
    },
    rateLimit: {
      enabled: process.env.NODE_ENV !== "test",
      storage: "database",
      customRules: {
        "/sign-in/*": { window: 60, max: 5 },
        "/sign-up/*": { window: 3600, max: 10 },
        "/change-password": { window: 600, max: 5 },
      },
    },
    advanced: {
      // Behind Cloudflare Tunnel, the tunnel sets the client IP and overwrites any the client sent.
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip", "x-forwarded-for"] },
      database: { generateId: "serial" },
    },
    plugins: [
      oidc,
      username({ minUsernameLength: 3, maxUsernameLength: 30, usernameValidator: (u) => USERNAME_RE.test(u.toLowerCase()) }), // stored lowercase
      nextCookies(), // last: lets Server Actions set the session cookie
    ],
  });
}

function safeOidcRedirect(value: unknown, baseUrl: string, allowAuthErrorPage: boolean): boolean {
  if (value === undefined) return true;
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const base = new URL(baseUrl);
    const target = new URL(value, base);
    if (target.origin !== base.origin) return false;
    if (allowAuthErrorPage && ["/login", "/signup"].includes(target.pathname)) return true;
    const path = `${target.pathname}${target.search}${target.hash}`;
    return safeInternalPath(path, "\u0000") !== "\u0000";
  } catch {
    return false;
  }
}

async function inviteTokenFromContext(ctx: { headers?: Headers | null } | null): Promise<string | null> {
  const header = ctx?.headers?.get(INVITE_HEADER);
  if (header) return header;
  const state = await getOAuthState();
  const serverContext = state?.serverContext;
  return typeof serverContext?.pulseInviteToken === "string" ? serverContext.pulseInviteToken : null;
}

export type Auth = ReturnType<typeof createAuth>;

// Per database, so a test that swaps the database (setDb) gets an auth bound to it.
const g = globalThis as typeof globalThis & { __pulseAuth?: { db: Db; auth: Auth } };

export function getAuth(): Auth {
  const db = getDb();
  if (g.__pulseAuth?.db !== db) g.__pulseAuth = { db, auth: createAuth(db) };
  return g.__pulseAuth.auth;
}

export type SessionUser = { userId: number; email: string; name: string; username: string | null; image: string | null };

function toUser(s: Awaited<ReturnType<Auth["api"]["getSession"]>>): SessionUser | null {
  if (!s) return null;
  const u = s.user as typeof s.user & { username?: string | null };
  return { userId: Number(u.id), email: u.email, name: u.name, username: u.username ?? null, image: u.image ?? null };
}

/** The signed-in user for a Server Component or Server Action, or null. Once per request (layout and page share it). */
export const currentUser = cache(async (): Promise<SessionUser | null> => {
  // Headers first: during `next build` this throws (the page is dynamic) before better-auth is ever created.
  const h = await headers();
  return toUser(await getAuth().api.getSession({ headers: h }));
});

/** The signed-in user for a route handler, from the request's own headers. */
export async function requestUser(req: Request): Promise<SessionUser | null> {
  return toUser(await getAuth().api.getSession({ headers: req.headers }));
}

export const SIGNED_OUT = { ok: false as const, error: "Signed out. Sign in again." };

// ── Demo instance ────────────────────────────────────────────────────────────
// The demo user's credentials live in ./demo (no Next imports), so scripts and the seed can use them.
export { DEMO_EMAIL, DEMO_PASSWORD } from "./demo";
