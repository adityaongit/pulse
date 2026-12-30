import { createServer, type Server } from "node:http";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { getAuth, INVITE_HEADER, requestUser } from "./auth";
import { parseConfig, type Config } from "./config";
import { type Db, setDb } from "./db";
import { account, invites, oauthTokens, session as authSession, user, verification } from "./db/schema";
import { copyDb, freshDb } from "./testing";
import { loadOidcDiscovery, setOidcDiscoveryState } from "./oidc-discovery";
import { createInvite, isAdmin, setSignupMode } from "./admin";
import { POST as backchannelLogout } from "@/app/oidc/backchannel-logout/route";
import { POST as browserLogout } from "@/app/logout/route";
import { GET as logoutCallback } from "@/app/oidc/logout/callback/route";
import { NextRequest } from "next/server";

const h = vi.hoisted(() => ({ cfg: undefined as unknown }));
vi.mock("./config", async (orig) => ({ ...(await orig<object>()), getConfig: () => h.cfg as Config }));
vi.mock("@/server/config", async (orig) => ({ ...(await orig<object>()), getConfig: () => h.cfg as Config }));

type Claims = {
  sub?: string;
  iss?: string;
  aud?: string | string[];
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
  exp?: number;
  nonce?: string;
  sid?: string;
};

let db: Db;
let server: Server;
let issuer: string;
let cfg: Config;
let publicJwk: Record<string, unknown>;
let signingKey: Awaited<ReturnType<typeof generateKeyPair>>["privateKey"];
let alternateSigningKey: Awaited<ReturnType<typeof generateKeyPair>>["privateKey"];
let tokenClaims: Claims = {};
let userInfoClaims: Partial<Claims> = {};
let useAlternateSigningKey = false;
let nextNonce = "";

const google = { GOOGLE_CLIENT_ID: "google-client", GOOGLE_CLIENT_SECRET: "google-secret" };

function cookieHeader(response: Response): string {
  return response.headers.getSetCookie().map((cookie) => cookie.split(";")[0]).join("; ");
}

async function signToken() {
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    iss: issuer,
    sub: "user-123",
    aud: "pulse-test-client",
    iat: now,
    exp: now + 300,
    nonce: nextNonce,
    email: "person@example.com",
    email_verified: true,
    name: "Pulse Person",
    ...tokenClaims,
  };
  const privateKey = useAlternateSigningKey ? alternateSigningKey : signingKey;
  return new SignJWT(payload).setProtectedHeader({ alg: "RS256", kid: "pulse-test" }).sign(privateKey);
}

async function startProvider() {
  const keys = await Promise.all([generateKeyPair("RS256"), generateKeyPair("RS256")]);
  signingKey = keys[0].privateKey;
  alternateSigningKey = keys[1].privateKey;
  publicJwk = { ...(await exportJWK(keys[0].publicKey)), use: "sig", alg: "RS256", kid: "pulse-test" };
  tokenClaims = {};
  userInfoClaims = {};
  useAlternateSigningKey = false;
  nextNonce = "";

  server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", issuer);
    if (url.pathname === "/.well-known/openid-configuration") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        userinfo_endpoint: `${issuer}/userinfo`,
        jwks_uri: `${issuer}/jwks`,
        end_session_endpoint: `${issuer}/end-session`,
        response_types_supported: ["code"],
        id_token_signing_alg_values_supported: ["RS256"],
        token_endpoint_auth_methods_supported: ["client_secret_post"],
      }));
      return;
    }
    if (url.pathname === "/jwks") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ keys: [publicJwk] }));
      return;
    }
    if (url.pathname === "/userinfo") {
      if (req.headers.authorization !== "Bearer opaque-access-token") {
        res.writeHead(401, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "invalid_token" }));
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({
        sub: "user-123",
        email: "person@example.com",
        email_verified: true,
        name: "Pulse Person",
        picture: "https://id.example.test/avatar.png",
        ...userInfoClaims,
      }));
      return;
    }
    if (url.pathname === "/token") {
      let body = "";
      for await (const chunk of req) body += chunk;
      const request = new URLSearchParams(body);
      if (request.get("code_verifier") === null || request.get("grant_type") !== "authorization_code") {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "invalid_request" }));
        return;
      }
      const idToken = await signToken();
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ access_token: "opaque-access-token", token_type: "Bearer", expires_in: 300, id_token: idToken }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("mock OIDC provider did not bind a TCP port");
  issuer = `http://127.0.0.1:${address.port}`;
}

async function startOidcFlow({
  requestSignUp = true,
  path = "/api/auth/sign-in/social",
  cookie,
  callbackURL = "/",
  errorCallbackURL = "/login?oidc=error",
  invite,
}: { requestSignUp?: boolean; path?: string; cookie?: string; callbackURL?: string; errorCallbackURL?: string; invite?: string } = {}) {
  const headers = new Headers({ origin: "http://localhost:3000", "content-type": "application/json" });
  if (cookie) headers.set("cookie", cookie);
  if (invite) headers.set(INVITE_HEADER, invite);
  const response = await getAuth().handler(new Request(`http://localhost:3000${path}`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      provider: "oidc",
      callbackURL,
      errorCallbackURL,
      newUserCallbackURL: "/onboarding",
      requestSignUp,
    }),
  }));
  const body = await response.json() as { url?: string };
  if (!response.ok || !body.url) throw new Error(`OAuth start failed (${response.status}): ${JSON.stringify(body)}`);
  const authorizationUrl = new URL(body.url);
  nextNonce = authorizationUrl.searchParams.get("nonce") ?? "";
  if (!authorizationUrl.searchParams.get("code_challenge")) throw new Error("PKCE challenge was not sent");
  return { authorizationUrl, cookies: cookieHeader(response), response };
}

async function finishOidcFlow(
  authorizationUrl: URL,
  cookies: string,
  { state = authorizationUrl.searchParams.get("state")!, code = "valid-code" }: { state?: string; code?: string } = {},
) {
  const callback = new URL("/api/auth/callback/oidc", "http://localhost:3000");
  callback.searchParams.set("state", state);
  callback.searchParams.set("code", code);
  return getAuth().handler(new Request(callback, { headers: { cookie: cookies } }));
}

const succeeded = (response: Response) => response.status === 302 && ["/", "/onboarding", "http://localhost:3000/", "http://localhost:3000/onboarding"].includes(response.headers.get("location") ?? "");

beforeEach(async () => {
  await startProvider();
  cfg = parseConfig({
    DATA_SOURCE: "google",
    ...google,
    APP_URL: "http://localhost:3000",
    OIDC_ENABLED: "true",
    OIDC_ISSUER_URL: issuer,
    OIDC_CLIENT_ID: "pulse-test-client",
    OIDC_CLIENT_SECRET: "oidc-client-secret",
    OIDC_AUTO_PROVISION: "true",
    SIGNUP: "open",
  });
  h.cfg = cfg;
  db = await freshDb();
  setOidcDiscoveryState({ status: "valid", metadata: await loadOidcDiscovery(cfg.oidc) });
});

afterEach(async () => {
  setOidcDiscoveryState({ status: "unavailable", message: "test cleanup" });
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

describe("native OIDC authentication", () => {
  it("ends the local OIDC session, starts provider logout and validates the callback state", async () => {
    tokenClaims.sid = "provider-session";
    const flow = await startOidcFlow({ requestSignUp: false });
    const callback = await finishOidcFlow(flow.authorizationUrl, flow.cookies);
    const cookie = cookieHeader(callback);
    const response = await browserLogout(new Request("http://localhost:3000/logout", {
      method: "POST", headers: { cookie, origin: "http://localhost:3000" },
    }));
    expect(response.status).toBe(303);
    expect(await getAuth().api.getSession({ headers: new Headers({ cookie }) })).toBeNull();
    const target = new URL(response.headers.get("location")!);
    expect(target.origin + target.pathname).toBe(`${issuer}/end-session`);
    expect(target.searchParams.get("client_id")).toBe("pulse-test-client");
    expect(target.searchParams.get("post_logout_redirect_uri")).toBe("http://localhost:3000/oidc/logout/callback");
    expect(target.searchParams.get("id_token_hint")).toBeTruthy();
    const state = target.searchParams.get("state")!;
    const stateCookie = cookieHeader(response);
    const ok = logoutCallback(new NextRequest(`http://localhost:3000/oidc/logout/callback?state=${state}`, { headers: { cookie: stateCookie } }));
    expect(ok.status).toBe(303);
    expect(ok.headers.get("location")).toBe("/login");
    const bad = logoutCallback(new NextRequest("http://localhost:3000/oidc/logout/callback?state=wrong", { headers: { cookie: stateCookie } }));
    expect(bad.status).toBe(400);
  });

  it("continues provider logout without an ID-token hint when that token is missing", async () => {
    const flow = await startOidcFlow({ requestSignUp: false });
    const callback = await finishOidcFlow(flow.authorizationUrl, flow.cookies);
    const cookie = cookieHeader(callback);
    const signedIn = await getAuth().api.getSession({ headers: new Headers({ cookie }) });
    const identity = await db.select().from(account).where(eq(account.userId, Number(signedIn!.user.id)));
    await db.update(account).set({ idToken: null }).where(eq(account.id, identity[0].id));
    setOidcDiscoveryState({ status: "valid", metadata: await loadOidcDiscovery(cfg.oidc) });
    const response = await browserLogout(new Request("http://localhost:3000/logout", {
      method: "POST", headers: { cookie, origin: "http://localhost:3000" },
    }));
    expect(response.status).toBe(303);
    const target = new URL(response.headers.get("location")!);
    expect(target.origin + target.pathname).toBe(`${issuer}/end-session`);
    expect(target.searchParams.has("id_token_hint")).toBe(false);
    expect(await getAuth().api.getSession({ headers: new Headers({ cookie }) })).toBeNull();
  });

  it("falls back to local logout when provider discovery has no end-session endpoint", async () => {
    const flow = await startOidcFlow({ requestSignUp: false });
    const callback = await finishOidcFlow(flow.authorizationUrl, flow.cookies);
    const cookie = cookieHeader(callback);
    const discovered = await loadOidcDiscovery(cfg.oidc);
    setOidcDiscoveryState({ status: "valid", metadata: { ...discovered, endSessionUrl: undefined } });
    const response = await browserLogout(new Request("http://localhost:3000/logout", {
      method: "POST", headers: { cookie, origin: "http://localhost:3000" },
    }));
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/login");
    expect(await getAuth().api.getSession({ headers: new Headers({ cookie }) })).toBeNull();
  });

  it("revokes the matching OIDC session through a signed back-channel request, preserving password sessions", async () => {
    tokenClaims.sid = "provider-session";
    const flow = await startOidcFlow({ requestSignUp: false });
    const callback = await finishOidcFlow(flow.authorizationUrl, flow.cookies);
    const oidcCookie = cookieHeader(callback);
    const signedIn = await getAuth().api.getSession({ headers: new Headers({ cookie: oidcCookie }) });
    expect(signedIn).not.toBeNull();
    await getAuth().api.setPassword({ headers: new Headers({ cookie: oidcCookie }), body: { newPassword: "oidc-fallback-password" } });
    const passwordResponse = await getAuth().handler(new Request("http://localhost:3000/api/auth/sign-in/email", {
      method: "POST", headers: { origin: "http://localhost:3000", "content-type": "application/json" },
      body: JSON.stringify({ email: "person@example.com", password: "oidc-fallback-password" }),
    }));
    const passwordCookie = cookieHeader(passwordResponse);
    expect(await getAuth().api.getSession({ headers: new Headers({ cookie: passwordCookie }) })).not.toBeNull();
    const now = Math.floor(Date.now() / 1000);
    const token = await new SignJWT({ iss: issuer, aud: "pulse-test-client", iat: now, exp: now + 300, jti: "logout-1", sub: "user-123", sid: "provider-session", events: { "http://schemas.openid.net/event/backchannel-logout": {} } })
      .setProtectedHeader({ alg: "RS256", kid: "pulse-test" }).sign(signingKey);
    const request = () => new Request("http://localhost:3000/oidc/backchannel-logout", {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ logout_token: token }),
    });
    expect((await backchannelLogout(request())).status).toBe(200);
    expect(await getAuth().api.getSession({ headers: new Headers({ cookie: oidcCookie }) })).toBeNull();
    expect(await requestUser(new Request("http://localhost:3000/api/private", { headers: { cookie: oidcCookie } }))).toBeNull();
    expect(await getAuth().api.getSession({ headers: new Headers({ cookie: passwordCookie }) })).not.toBeNull();
    expect((await backchannelLogout(request())).status).toBe(400);
  });

  it("creates a user only after the state, PKCE, signed ID token, issuer, audience, expiry and nonce checks pass", async () => {
    tokenClaims.sid = "provider-session";
    const flow = await startOidcFlow({ requestSignUp: false });
    expect(flow.response.headers.get("set-cookie")).toBeTruthy();
    expect(flow.authorizationUrl.searchParams.get("response_type")).toBe("code");
    expect(flow.authorizationUrl.searchParams.get("code_challenge_method")).toBe("S256");
    expect(flow.authorizationUrl.searchParams.get("scope")).toContain("openid");

    const callback = await finishOidcFlow(flow.authorizationUrl, flow.cookies);
    expect(callback.status).toBe(302);
    expect(callback.headers.get("location")).toBe("/onboarding");
    const sessionCookie = cookieHeader(callback);
    expect(sessionCookie).toContain("session_token=");
    const created = await db.select().from(user).where(eq(user.email, "person@example.com"));
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ name: "Pulse Person", image: "https://id.example.test/avatar.png", emailVerified: true, username: null, role: "user" });
    const accounts = await db.select().from(account).where(eq(account.userId, created[0].id));
    expect(accounts).toHaveLength(1);
    expect(accounts[0]).toMatchObject({ providerId: "oidc", accountId: JSON.stringify([issuer, "user-123"]) });
    expect(await db.select().from(authSession).where(eq(authSession.userId, created[0].id))).toMatchObject([
      { oidcIssuer: issuer, oidcSubject: "user-123", oidcSid: "provider-session", oidcProviderId: "oidc" },
    ]);
    expect((await getAuth().api.getSession({ headers: new Headers({ cookie: sessionCookie }) }))?.user.id).toBe(String(created[0].id));
    const lastMethod = await getAuth().api.unlinkAccount({ headers: new Headers({ cookie: sessionCookie }), body: { accountId: String(accounts[0].id) } }).then(
      () => "ok",
      (error: { body?: { code?: string } }) => error.body?.code,
    );
    expect(lastMethod).toBe("FAILED_TO_UNLINK_LAST_ACCOUNT");
    await getAuth().api.setPassword({ headers: new Headers({ cookie: sessionCookie }), body: { newPassword: "oidc-fallback-password" } });
    expect(await getAuth().api.signInEmail({ body: { email: "person@example.com", password: "oidc-fallback-password" } })).toMatchObject({
      user: { email: "person@example.com" },
    });
    const sessions = await db.select().from(authSession).where(eq(authSession.userId, created[0].id));
    expect(sessions.some((s) => s.oidcIssuer === null && s.oidcSubject === null)).toBe(true);

    const returning = await startOidcFlow({ requestSignUp: false });
    const returningCallback = await finishOidcFlow(returning.authorizationUrl, returning.cookies);
    expect(returningCallback.status).toBe(302);
    expect((await db.select().from(user).where(eq(user.email, "person@example.com")))).toHaveLength(1);
    const replay = await finishOidcFlow(returning.authorizationUrl, returning.cookies);
    expect(succeeded(replay)).toBe(false);
    await getAuth().api.signOut({ headers: new Headers({ cookie: sessionCookie }) });
    expect(await getAuth().api.getSession({ headers: new Headers({ cookie: sessionCookie }) })).toBeNull();
  });

  it("uses UserInfo claims when optional profile claims are absent from the ID token", async () => {
    tokenClaims = { email: undefined, email_verified: undefined, name: undefined, picture: undefined };
    const flow = await startOidcFlow();
    const callback = await finishOidcFlow(flow.authorizationUrl, flow.cookies);
    expect(callback.status).toBe(302);
    expect(await db.select().from(user).where(eq(user.email, "person@example.com"))).toMatchObject([
      expect.objectContaining({ name: "Pulse Person", image: "https://id.example.test/avatar.png", emailVerified: true }),
    ]);
  });

  it("rejects UserInfo claims when the subject differs from the verified ID token", async () => {
    userInfoClaims = { sub: "different-user" };
    const flow = await startOidcFlow();
    const callback = await finishOidcFlow(flow.authorizationUrl, flow.cookies);
    expect(succeeded(callback)).toBe(false);
    expect(await db.select().from(user).where(eq(user.email, "person@example.com"))).toHaveLength(0);
  });

  it("uses Better Auth's database session expiry for OIDC users", async () => {
    const flow = await startOidcFlow();
    const callback = await finishOidcFlow(flow.authorizationUrl, flow.cookies);
    const cookie = cookieHeader(callback);
    const active = await getAuth().api.getSession({ headers: new Headers({ cookie }) });
    expect(active).not.toBeNull();
    await db.update(authSession)
      .set({ expiresAt: new Date(Date.now() - 1_000) })
      .where(eq(authSession.token, active!.session.token));
    expect(await getAuth().api.getSession({ headers: new Headers({ cookie }) })).toBeNull();
  });

  it.each([
    ["tampered state", (url: URL) => ({ state: `${url.searchParams.get("state")}-tampered` })],
    ["bad nonce", () => { tokenClaims = { nonce: "attacker-nonce" }; return {}; }],
    ["bad signature", () => { useAlternateSigningKey = true; return {}; }],
    ["expired token", () => { tokenClaims = { exp: Math.floor(Date.now() / 1000) - 10 }; return {}; }],
    ["wrong issuer", () => { tokenClaims = { iss: "https://attacker.example" }; return {}; }],
    ["wrong audience", () => { tokenClaims = { aud: "different-client" }; return {}; }],
    ["missing email", () => { tokenClaims = { email: undefined }; userInfoClaims = { email: undefined }; return {}; }],
    ["unverified email", () => { tokenClaims = { email_verified: false }; userInfoClaims = { email_verified: false }; return {}; }],
  ])("rejects %s without creating a local account", async (_label, arrange) => {
    const flow = await startOidcFlow();
    const options = arrange(flow.authorizationUrl);
    const callback = await finishOidcFlow(flow.authorizationUrl, flow.cookies, options);
    expect(succeeded(callback)).toBe(false);
    expect(await db.select().from(user).where(eq(user.email, "person@example.com"))).toHaveLength(0);
  });

  it("rejects email collisions and unknown identities when provisioning is disabled, without implicit account linking", async () => {
    const existing = await getAuth().api.signUpEmail({ body: { name: "Existing", email: "person@example.com", username: "existing", password: "password-long-enough" } });
    const accountsBefore = await db.select().from(account).where(eq(account.userId, Number(existing.user.id)));
    const collision = await startOidcFlow();
    const collisionCallback = await finishOidcFlow(collision.authorizationUrl, collision.cookies);
    expect(succeeded(collisionCallback)).toBe(false);
    expect((await db.select().from(user).where(eq(user.email, "person@example.com")))).toHaveLength(1);
    expect(await db.select().from(account).where(eq(account.userId, Number(existing.user.id)))).toHaveLength(accountsBefore.length);

    h.cfg = parseConfig({ DATA_SOURCE: "google", ...google, APP_URL: "http://localhost:3000", OIDC_ENABLED: "true", OIDC_ISSUER_URL: issuer, OIDC_CLIENT_ID: "pulse-test-client", OIDC_CLIENT_SECRET: "oidc-client-secret", OIDC_AUTO_PROVISION: "false", SIGNUP: "open" });
    db = await freshDb();
    const unknown = await startOidcFlow({ requestSignUp: true });
    const unknownCallback = await finishOidcFlow(unknown.authorizationUrl, unknown.cookies);
    expect(succeeded(unknownCallback)).toBe(false);
    expect(await db.select().from(user).where(eq(user.email, "person@example.com"))).toHaveLength(0);
  });

  it("links an existing account only by explicit signed-in action, preserves its user ID and Google grant, and rejects duplicate linking", async () => {
    const existing = await getAuth().api.signUpEmail({ body: { name: "Existing", email: "legacy@example.com", username: "legacy", password: "password-long-enough" } });
    const userId = Number(existing.user.id);
    await db.insert(oauthTokens).values({
      userId,
      accessToken: "google-access",
      refreshToken: "google-refresh",
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
      scope: "googlehealth.readonly",
      revokedAt: null,
      updatedAt: Math.floor(Date.now() / 1000),
      googleEmail: "health@example.com",
    });
    const signedIn = await getAuth().api.signInEmail({ body: { email: "legacy@example.com", password: "password-long-enough" }, asResponse: true });
    const session = cookieHeader(signedIn);
    const link = await startOidcFlow({ path: "/api/auth/link-social", requestSignUp: false, cookie: session });
    const linked = await finishOidcFlow(link.authorizationUrl, `${session}; ${link.cookies}`);
    expect(linked.status).toBe(302);
    expect(await db.select().from(user).where(eq(user.id, userId))).toHaveLength(1);
    expect(await db.select().from(account).where(eq(account.userId, userId))).toMatchObject([
      expect.objectContaining({ providerId: "credential" }),
      expect.objectContaining({ providerId: "oidc", accountId: JSON.stringify([issuer, "user-123"]) }),
    ]);
    expect(await db.select().from(oauthTokens).where(eq(oauthTokens.userId, userId))).toMatchObject([
      expect.objectContaining({ accessToken: "google-access", refreshToken: "google-refresh", revokedAt: null }),
    ]);

    const again = await startOidcFlow({ path: "/api/auth/link-social", requestSignUp: false, cookie: session });
    const duplicate = await finishOidcFlow(again.authorizationUrl, `${session}; ${again.cookies}`);
    expect(succeeded(duplicate)).toBe(true); // repeating the same link is idempotent
    expect(await db.select().from(account).where(eq(account.userId, userId))).toHaveLength(2);

    await getAuth().api.signUpEmail({ body: { name: "Second", email: "second@example.com", username: "second", password: "password-long-enough" } });
    const secondSession = cookieHeader(await getAuth().api.signInEmail({ body: { email: "second@example.com", password: "password-long-enough" }, asResponse: true }));
    const stolenLink = await startOidcFlow({ path: "/api/auth/link-social", requestSignUp: false, cookie: secondSession });
    const stolenLinkCallback = await finishOidcFlow(stolenLink.authorizationUrl, `${secondSession}; ${stolenLink.cookies}`);
    expect(succeeded(stolenLinkCallback)).toBe(false);
    expect(await db.select().from(account).where(eq(account.userId, Number((await db.select().from(user).where(eq(user.email, "second@example.com")))[0].id)))).toHaveLength(1);

    const login = await startOidcFlow({ requestSignUp: false });
    const returned = await finishOidcFlow(login.authorizationUrl, login.cookies);
    expect(returned.status).toBe(302);
    expect((await db.select().from(user).where(eq(user.email, "legacy@example.com")))[0].id).toBe(userId);

    const oidcAccount = (await db.select().from(account).where(eq(account.userId, userId))).find((row) => row.providerId === "oidc")!;
    await getAuth().api.unlinkAccount({ headers: new Headers({ cookie: session }), body: { accountId: String(oidcAccount.id) } });
    expect(await db.select().from(account).where(eq(account.userId, userId))).toMatchObject([expect.objectContaining({ providerId: "credential" })]);
    expect(await db.select().from(oauthTokens).where(eq(oauthTokens.userId, userId))).toMatchObject([
      expect.objectContaining({ accessToken: "google-access", refreshToken: "google-refresh", revokedAt: null }),
    ]);
  });

  it("enforces closed registration and reserves owner email claims for the first verified account", async () => {
    await setSignupMode(db, "closed");
    const refused = await startOidcFlow();
    const refusedCallback = await finishOidcFlow(refused.authorizationUrl, refused.cookies);
    expect(succeeded(refusedCallback)).toBe(false);
    expect(await db.select().from(user).where(eq(user.email, "person@example.com"))).toHaveLength(0);

    cfg = parseConfig({ DATA_SOURCE: "google", ...google, APP_URL: "http://localhost:3000", ADMIN_EMAILS: "person@example.com", OIDC_ENABLED: "true", OIDC_ISSUER_URL: issuer, OIDC_CLIENT_ID: "pulse-test-client", OIDC_CLIENT_SECRET: "oidc-client-secret", SIGNUP: "closed" });
    h.cfg = cfg;
    db = await freshDb();
    await db.delete(user);
    const firstOwner = await startOidcFlow();
    const ownerCallback = await finishOidcFlow(firstOwner.authorizationUrl, firstOwner.cookies);
    expect(ownerCallback.status).toBe(302);
    const [owner] = await db.select().from(user).where(eq(user.email, "person@example.com"));
    expect(await isAdmin(db, owner.id)).toBe(true);

    await db.delete(user).where(eq(user.id, owner.id));
    tokenClaims = { email_verified: false };
    userInfoClaims = { email_verified: false };
    const unverifiedOwner = await startOidcFlow();
    const unverifiedCallback = await finishOidcFlow(unverifiedOwner.authorizationUrl, unverifiedOwner.cookies);
    expect(succeeded(unverifiedCallback)).toBe(false);
    expect(await db.select().from(user).where(eq(user.email, "person@example.com"))).toHaveLength(0);
  });

  it("carries an explicit OIDC registration request through the OAuth round trip and enforces invite-only registration", async () => {
    h.cfg = parseConfig({
      DATA_SOURCE: "google",
      ...google,
      APP_URL: "http://localhost:3000",
      OIDC_ENABLED: "true",
      OIDC_ISSUER_URL: issuer,
      OIDC_CLIENT_ID: "pulse-test-client",
      OIDC_CLIENT_SECRET: "oidc-client-secret",
      OIDC_AUTO_PROVISION: "true",
      SIGNUP: "invite",
    });
    db = await freshDb();
    const token = await createInvite(db, 1, null);

    const badInvite = await startOidcFlow({ invite: "not-an-invite" });
    const badInviteCallback = await finishOidcFlow(badInvite.authorizationUrl, badInvite.cookies);
    expect(succeeded(badInviteCallback)).toBe(false);
    expect(await db.select().from(user).where(eq(user.email, "person@example.com"))).toHaveLength(0);

    const invited = await startOidcFlow({ invite: token });
    const invitedCallback = await finishOidcFlow(invited.authorizationUrl, invited.cookies);
    expect(succeeded(invitedCallback)).toBe(true);
    const [accountUser] = await db.select().from(user).where(eq(user.email, "person@example.com"));
    const [invite] = await db.select().from(invites);
    expect(invite.usedBy).toBe(accountUser.id);
  });

  it("starts auto-login through the validated provider endpoints and drops unsafe next paths", async () => {
    h.cfg = parseConfig({
      DATA_SOURCE: "google",
      ...google,
      APP_URL: "http://localhost:3000",
      OIDC_ENABLED: "true",
      OIDC_ISSUER_URL: issuer,
      OIDC_CLIENT_ID: "pulse-test-client",
      OIDC_CLIENT_SECRET: "oidc-client-secret",
      OIDC_AUTO_LOGIN: "true",
      SIGNUP: "open",
    });
    db = await freshDb();
    const { GET } = await import("../app/oidc/start/route");
    const response = await GET(new Request("http://localhost:3000/oidc/start?next=%2F%2Fattacker.example"));
    expect(response.status).toBe(303);
    const redirect = new URL(response.headers.get("location")!);
    expect(redirect.origin).toBe(issuer);
    expect(redirect.searchParams.get("redirect_uri")).toBe("http://localhost:3000/api/auth/callback/oidc");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(cookieHeader(response)).toContain("state=");
    const [state] = await db.select().from(verification).where(eq(verification.identifier, `auth-state:${redirect.searchParams.get("state")}`));
    expect(JSON.parse(state.value)).toMatchObject({ callbackURL: "http://localhost:3000/", errorURL: expect.stringContaining("/login?oidc=error") });
  });

  it("does not allow unsafe callbacks or password login when it is disabled", async () => {
    const unsafe = await getAuth().handler(new Request("http://localhost:3000/api/auth/sign-in/social", {
      method: "POST",
      headers: { origin: "http://localhost:3000", "content-type": "application/json" },
      body: JSON.stringify({ provider: "oidc", callbackURL: "https://attacker.example/steal", requestSignUp: true }),
    }));
    expect(unsafe.status).toBe(400);

    await getAuth().api.signUpEmail({ body: { name: "Password User", email: "password@example.com", username: "passworduser", password: "password-long-enough" } });
    db = await copyDb(db);

    h.cfg = parseConfig({ DATA_SOURCE: "google", ...google, APP_URL: "http://localhost:3000", OIDC_ENABLED: "true", OIDC_ISSUER_URL: issuer, OIDC_CLIENT_ID: "pulse-test-client", OIDC_CLIENT_SECRET: "oidc-client-secret", OIDC_ALLOW_PASSWORD_LOGIN: "false" });
    setDb(db);
    for (const [path, body] of [
      ["/api/auth/sign-in/email", { email: "password@example.com", password: "password-long-enough" }],
      ["/api/auth/sign-in/username", { username: "passworduser", password: "password-long-enough" }],
    ] as const) {
      const password = await getAuth().handler(new Request(`http://localhost:3000${path}`, {
        method: "POST",
        headers: { origin: "http://localhost:3000", "content-type": "application/json" },
        body: JSON.stringify(body),
      }));
      expect(password.status).toBe(403);
      expect((await password.json() as { code?: string }).code).toBe("PASSWORD_SIGN_IN_DISABLED");
    }
  });

  it("allows a same-origin signup error callback without allowing signup as a success redirect", async () => {
    const signupError = await startOidcFlow({ errorCallbackURL: "/signup?oidc=error&invite=current" });
    expect(signupError.response.ok).toBe(true);

    const signupSuccess = await getAuth().handler(new Request("http://localhost:3000/api/auth/sign-in/social", {
      method: "POST",
      headers: { origin: "http://localhost:3000", "content-type": "application/json" },
      body: JSON.stringify({ provider: "oidc", callbackURL: "/signup", requestSignUp: true }),
    }));
    expect(signupSuccess.status).toBe(400);
  });
});
