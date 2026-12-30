const INTERNAL_ORIGIN = "https://pulse.invalid";

/** Return a same-origin path suitable for a post-authentication redirect. */
export function safeInternalPath(input: unknown, fallback = "/"): string {
  if (
    typeof input !== "string" ||
    input.length === 0 ||
    input.length > 2048 ||
    !input.startsWith("/") ||
    input.startsWith("//") ||
    input.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(input)
  ) return fallback;

  try {
    const url = new URL(input, INTERNAL_ORIGIN);
    if (url.origin !== INTERNAL_ORIGIN) return fallback;
    if (["/login", "/signup", "/forgot", "/logout", "/oidc/start", "/api/auth"].some((path) => url.pathname === path || url.pathname.startsWith(`${path}/`)))
      return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
