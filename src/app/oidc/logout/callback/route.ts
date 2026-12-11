import { NextRequest, NextResponse } from "next/server";
import { getConfig } from "@/server/config";
import { logoutStateCookie, validLogoutState } from "@/server/oidc-rp-logout";

export function GET(request: NextRequest) {
  const config = getConfig();
  const secure = config.appUrl?.startsWith("https://") ?? process.env.NODE_ENV === "production";
  const name = logoutStateCookie(secure);
  const states = request.nextUrl.searchParams.getAll("state");
  const valid = states.length === 1 && validLogoutState(states[0], request.cookies.get(name)?.value);
  const response = new NextResponse(null, { status: valid ? 303 : 400, headers: { ...(valid && { Location: "/login" }), "cache-control": "no-store", "referrer-policy": "no-referrer" } });
  response.cookies.set(name, "", { path: "/", maxAge: 0, httpOnly: true, sameSite: "lax", secure });
  return response;
}
