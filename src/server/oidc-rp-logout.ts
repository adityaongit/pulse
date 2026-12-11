import { randomBytes, timingSafeEqual } from "node:crypto";

export const LOGOUT_STATE_MAX_AGE = 300;

export function logoutStateCookie(secure: boolean): string {
  return secure ? "__Host-pulse-oidc-logout" : "pulse-oidc-logout";
}

export function newLogoutState(): string {
  return `${Math.floor(Date.now() / 1000)}.${randomBytes(32).toString("base64url")}`;
}

export function validLogoutState(state: string | null, cookie: string | undefined, now = Date.now()): boolean {
  if (!state || !cookie || !/^\d{10}\.[A-Za-z0-9_-]{43}$/.test(state) || !/^\d{10}\.[A-Za-z0-9_-]{43}$/.test(cookie)) return false;
  const timestamp = Number(state.split(".")[0]);
  const seconds = Math.floor(now / 1000);
  return timestamp <= seconds + 60 && timestamp >= seconds - LOGOUT_STATE_MAX_AGE &&
    timingSafeEqual(Buffer.from(state), Buffer.from(cookie));
}

/** Reject browser cross-site requests, including same-site requests from sibling origins. */
export function sameOriginLogout(request: Request, appUrl: string | null): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return false;
  const origin = request.headers.get("origin");
  if (!origin) return site === "same-origin"; // A cookie-less or unproven cross-site POST is not a browser logout.
  try {
    if (appUrl) return new URL(origin).origin === new URL(appUrl).origin;
    return new URL(origin).host === (request.headers.get("host") ?? new URL(request.url).host);
  } catch {
    return false;
  }
}
