import { getAuth } from "@/server/auth";
import { getConfig } from "@/server/config";
import { OIDC_LOGOUT_COOKIE } from "@/lib/auth-constants";
import { NextResponse } from "next/server";

/**
 * Sign out: ends the session and clears its cookie. The Google grant stays, so sync keeps running. A cross-site POST
 * carries no session (the cookie is SameSite=Lax), so it signs out nobody. The redirect is relative: behind a tunnel
 * request.url is the container's own address (http://0.0.0.0:3000), not the host the browser used.
 */
export async function POST(request: Request) {
  const out = await getAuth()
    .api.signOut({ headers: request.headers, asResponse: true })
    .catch(() => null);
  // Keep the redirect relative so a reverse proxy never leaks the container's internal host name.
  const res = new NextResponse(null, { status: 303, headers: { Location: "/login" } });
  for (const c of out?.headers.getSetCookie() ?? []) res.headers.append("set-cookie", c);
  const config = getConfig();
  if (config.oidc.enabled && config.oidc.autoLogin) {
    res.cookies.set(OIDC_LOGOUT_COOKIE, "1", {
      path: "/",
      maxAge: 300,
      httpOnly: true,
      sameSite: "lax",
      secure: config.appUrl?.startsWith("https://") ?? process.env.NODE_ENV === "production",
    });
  }
  return res;
}
