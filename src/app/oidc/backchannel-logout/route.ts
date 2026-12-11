import { getConfig } from "@/server/config";
import { getDb } from "@/server/db";
import { revokeOidcSessions } from "@/server/oidc-backchannel";
import { getOidcDiscoveryState } from "@/server/oidc-discovery";
import { logoutKeySet, OidcLogoutKeysUnavailable, verifyLogoutToken } from "@/server/oidc-logout-token";

const MAX_BODY_BYTES = 24_000;
let cached: { jwksUrl: string; keys: ReturnType<typeof logoutKeySet> } | undefined;

async function readBody(request: Request): Promise<string> {
  if (!request.body) throw new Error("Missing body");
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let body = "";
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) return body + decoder.decode();
    bytes += chunk.value.byteLength;
    if (bytes > MAX_BODY_BYTES) {
      await reader.cancel();
      throw new Error("Body too large");
    }
    body += decoder.decode(chunk.value, { stream: true });
  }
}

export async function POST(request: Request): Promise<Response> {
  const cfg = getConfig().oidc;
  const discovery = getOidcDiscoveryState();
  if (!cfg.enabled || !cfg.clientId || discovery?.status !== "valid" || discovery.metadata.issuer !== cfg.issuerUrl)
    return new Response(null, { status: 503, headers: { "cache-control": "no-store" } });
  if (!/^application\/x-www-form-urlencoded(?:\s*;|\s*$)/i.test(request.headers.get("content-type") ?? ""))
    return new Response(null, { status: 400, headers: { "cache-control": "no-store" } });
  let identity;
  try {
    const params = new URLSearchParams(await readBody(request));
    const tokens = params.getAll("logout_token");
    if (tokens.length !== 1 || !tokens[0]) throw new Error("Missing logout token");
    if (!cached || cached.jwksUrl !== discovery.metadata.jwksUrl)
      cached = { jwksUrl: discovery.metadata.jwksUrl, keys: logoutKeySet(discovery.metadata) };
    identity = await verifyLogoutToken(tokens[0], discovery.metadata, cfg.clientId, cached.keys);
  } catch (error) {
    if (error instanceof OidcLogoutKeysUnavailable)
      return new Response(null, { status: 503, headers: { "cache-control": "no-store" } });
    return new Response(null, { status: 400, headers: { "cache-control": "no-store" } });
  }
  try {
    const accepted = await revokeOidcSessions(getDb(), cfg.providerId, identity);
    return new Response(null, { status: accepted ? 200 : 400, headers: { "cache-control": "no-store" } });
  } catch {
    return new Response(null, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
