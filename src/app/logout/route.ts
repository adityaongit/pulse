import { decodeJwt } from "jose";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { OIDC_LOGOUT_COOKIE } from "@/lib/auth-constants";
import { getAuth } from "@/server/auth";
import { getConfig } from "@/server/config";
import { getDb } from "@/server/db";
import { account, session } from "@/server/db/schema";
import { getOidcDiscoveryState } from "@/server/oidc-discovery";
import { LOGOUT_STATE_MAX_AGE, logoutStateCookie, newLogoutState, sameOriginLogout } from "@/server/oidc-rp-logout";

export async function POST(request: Request) {
  const config = getConfig();
  if (!sameOriginLogout(request, config.appUrl)) return new Response(null, { status: 403 });
  const auth = getAuth();
  let current;
  try {
    current = await auth.api.getSession({ headers: request.headers });
  } catch {
    return new Response(null, { status: 503, headers: { "cache-control": "no-store" } });
  }
  let endSessionUrl: URL | undefined;
  let state: string | undefined;
  const discovery = getOidcDiscoveryState();
  // Only an OIDC-created session starts provider logout. A linked password session is independent.
  if (current && config.oidc.enabled && config.appUrl && config.oidc.clientId && discovery?.status === "valid" &&
      discovery.metadata.issuer === config.oidc.issuerUrl && discovery.metadata.endSessionUrl) {
    try {
      const base = new URL(config.appUrl);
      if (!["https:", "http:"].includes(base.protocol) || base.username || base.password) throw new Error("Invalid app URL");
      const [binding] = await getDb().select().from(session).where(eq(session.id, Number(current.session.id)));
      if (binding?.oidcIssuer === config.oidc.issuerUrl && binding.oidcProviderId === config.oidc.providerId && binding.oidcSubject) {
        const [linked] = await getDb().select({ idToken: account.idToken }).from(account).where(and(
          eq(account.userId, Number(current.user.id)), eq(account.providerId, config.oidc.providerId),
          eq(account.accountId, JSON.stringify([binding.oidcIssuer, binding.oidcSubject])),
        ));
        endSessionUrl = new URL(discovery.metadata.endSessionUrl);
        endSessionUrl.searchParams.delete("id_token_hint");
        endSessionUrl.searchParams.set("client_id", config.oidc.clientId);
        endSessionUrl.searchParams.set("post_logout_redirect_uri", new URL("/oidc/logout/callback", base).toString());
        state = newLogoutState();
        endSessionUrl.searchParams.set("state", state);
        // Account tokens can have been replaced by a later login. Only use a hint matching this session.
        if (linked?.idToken && linked.idToken.length <= 16_384) {
          try {
            const claims = decodeJwt(linked.idToken);
            const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
            if (typeof claims.exp === "number" && claims.exp > Math.floor(Date.now() / 1000) &&
                claims.iss === binding.oidcIssuer && claims.sub === binding.oidcSubject && aud.includes(config.oidc.clientId) &&
                (!binding.oidcSid || claims.sid === binding.oidcSid)) endSessionUrl.searchParams.set("id_token_hint", linked.idToken);
          } catch { /* Missing or unusable hint: client_id still identifies the RP. */ }
        }
      }
    } catch { endSessionUrl = undefined; state = undefined; /* Still end the local session. */ }
  }
  const out = await auth.api.signOut({ headers: request.headers, asResponse: true }).catch(() => null);
  // Better Auth catches storage errors in signOut; confirm revocation rather than claiming success.
  if (!out?.ok || (current && await auth.api.getSession({ headers: request.headers }).catch(() => current)))
    return new Response(null, { status: 503, headers: { "cache-control": "no-store" } });
  const res = new NextResponse(null, { status: 303, headers: { Location: endSessionUrl?.toString() ?? "/login", "cache-control": "no-store", "referrer-policy": "no-referrer" } });
  for (const c of out.headers.getSetCookie()) res.headers.append("set-cookie", c);
  const secure = config.appUrl?.startsWith("https://") ?? process.env.NODE_ENV === "production";
  if (state && endSessionUrl) res.cookies.set(logoutStateCookie(secure), state, { path: "/", maxAge: LOGOUT_STATE_MAX_AGE, httpOnly: true, sameSite: "lax", secure });
  if (config.oidc.enabled && config.oidc.autoLogin) res.cookies.set(OIDC_LOGOUT_COOKIE, "1", { path: "/", maxAge: 300, httpOnly: true, sameSite: "lax", secure });
  return res;
}
