import { NextResponse } from "next/server";
import { getAuth } from "@/server/auth";
import { getConfig } from "@/server/config";
import { getOidcDiscoveryState } from "@/server/oidc-discovery";
import { safeInternalPath } from "@/lib/internal-redirect";

function loginError(requestUrl: URL, appUrl: string, next: string, reason: "unavailable" | "error") {
  const target = new URL("/login", appUrl || requestUrl.origin);
  target.searchParams.set("oidc", reason);
  target.searchParams.set("next", next);
  const response = NextResponse.redirect(target, { status: 303 });
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const config = getConfig();
  const next = safeInternalPath(requestUrl.searchParams.get("next"));
  if (!config.oidc.enabled) return loginError(requestUrl, config.appUrl ?? requestUrl.origin, next, "unavailable");

  const discovery = getOidcDiscoveryState();
  if (!discovery || discovery.status !== "valid")
    return loginError(requestUrl, config.appUrl ?? requestUrl.origin, next, "unavailable");

  const appUrl = config.appUrl ?? requestUrl.origin;
  const callbackURL = new URL(next, appUrl).toString();
  const errorCallbackURL = new URL("/login", appUrl);
  errorCallbackURL.searchParams.set("oidc", "error");
  errorCallbackURL.searchParams.set("next", next);

  try {
    const authHeaders = new Headers(request.headers);
    authHeaders.set("origin", appUrl);
    authHeaders.set("content-type", "application/json");
    const authRequest = new Request(new URL("/api/auth/sign-in/social", requestUrl), {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        provider: config.oidc.providerId,
        callbackURL,
        errorCallbackURL: errorCallbackURL.toString(),
      }),
    });
    const authResponse = await getAuth().handler(authRequest);
    if (!authResponse.ok) return loginError(requestUrl, appUrl, next, "unavailable");

    let location = authResponse.headers.get("location");
    if (!location) {
      const body = await authResponse.json().catch(() => null) as { url?: unknown } | null;
      if (typeof body?.url === "string") location = body.url;
    }
    if (!location) return loginError(requestUrl, appUrl, next, "unavailable");

    const authorization = new URL(location);
    const expectedAuthorization = new URL(discovery.metadata.authorizationUrl);
    if (authorization.origin !== expectedAuthorization.origin || authorization.pathname !== expectedAuthorization.pathname)
      return loginError(requestUrl, appUrl, next, "unavailable");

    const response = NextResponse.redirect(authorization, { status: 303 });
    response.headers.set("Cache-Control", "no-store");
    for (const cookie of authResponse.headers.getSetCookie()) response.headers.append("set-cookie", cookie);
    return response;
  } catch {
    return loginError(requestUrl, appUrl, next, "error");
  }
}
