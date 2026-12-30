import type { Config } from "./config";

const MAX_DISCOVERY_BYTES = 1_000_000;
const SAFE_ID_TOKEN_ALGORITHMS = new Set(["RS256", "RS384", "RS512", "PS256", "PS384", "PS512", "ES256", "ES384", "ES512", "EdDSA"]);

export type OidcDiscoveryMetadata = {
  issuer: string;
  authorizationUrl: string;
  tokenUrl: string;
  userInfoUrl?: string;
  jwksUrl: string;
  endSessionUrl?: string;
  authentication: "basic" | "post";
  signingAlgorithms: string[];
};

export type OidcDiscoveryState =
  | { status: "valid"; metadata: OidcDiscoveryMetadata }
  | { status: "unavailable" | "invalid"; message: string };

export class OidcDiscoveryError extends Error {
  constructor(readonly kind: "unavailable" | "invalid", message: string) {
    super(message);
    this.name = "OidcDiscoveryError";
  }
}

const globalState = globalThis as typeof globalThis & { __pulseOidcDiscovery?: OidcDiscoveryState };

export function setOidcDiscoveryState(state: OidcDiscoveryState): void {
  globalState.__pulseOidcDiscovery = state;
}

export function getOidcDiscoveryState(): OidcDiscoveryState | undefined {
  return globalState.__pulseOidcDiscovery;
}

export function oidcDiscoveryUrl(issuer: string): string {
  return `${issuer.replace(/\/+$/, "")}/.well-known/openid-configuration`;
}

function isLoopback(hostname: string): boolean {
  return ["localhost", "127.0.0.1", "::1", "[::1]"].includes(hostname.toLowerCase());
}

function endpoint(value: unknown, name: string, allowLoopbackHttp: boolean): string {
  if (typeof value !== "string") throw new OidcDiscoveryError("invalid", `OIDC discovery is missing a valid ${name}.`);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new OidcDiscoveryError("invalid", `OIDC discovery contains an invalid ${name}.`);
  }
  const secure = url.protocol === "https:";
  const localHttp = allowLoopbackHttp && url.protocol === "http:" && isLoopback(url.hostname);
  if ((!secure && !localHttp) || url.username || url.password || url.hash)
    throw new OidcDiscoveryError("invalid", `OIDC discovery ${name} must use HTTPS and must not contain credentials or a fragment.`);
  return url.toString();
}

async function readLimitedText(response: Response): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > MAX_DISCOVERY_BYTES) {
      await reader.cancel();
      throw new OidcDiscoveryError("invalid", "The OIDC discovery document is larger than 1 MB.");
    }
    text += decoder.decode(value, { stream: true });
  }
}

/** Fetch and validate the provider's standard discovery document before exposing it to Generic OAuth. */
export async function loadOidcDiscovery(
  oidc: Config["oidc"],
  fetcher: typeof fetch = fetch,
): Promise<OidcDiscoveryMetadata> {
  if (!oidc.enabled || !oidc.issuerUrl || !oidc.clientId)
    throw new OidcDiscoveryError("invalid", "OIDC is enabled but its issuer or client ID is missing.");

  let issuer: URL;
  try {
    issuer = new URL(oidc.issuerUrl);
  } catch {
    throw new OidcDiscoveryError("invalid", "OIDC_ISSUER_URL is not a valid URL.");
  }
  const allowLoopbackHttp = process.env.NODE_ENV !== "production" && isLoopback(issuer.hostname);
  const discoveryUrl = endpoint(oidcDiscoveryUrl(oidc.issuerUrl), "discovery URL", allowLoopbackHttp);

  let response: Response;
  try {
    response = await fetcher(discoveryUrl, {
      headers: { accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    throw new OidcDiscoveryError("unavailable", `Could not reach the OIDC discovery document at ${discoveryUrl}. Check the issuer URL and network, then restart Pulse.`);
  }
  if (response.status >= 500 || response.status === 429)
    throw new OidcDiscoveryError("unavailable", `The OIDC discovery endpoint returned HTTP ${response.status}. Try again when the provider is available.`);
  if (!response.ok)
    throw new OidcDiscoveryError("invalid", `The OIDC discovery endpoint returned HTTP ${response.status}. Check OIDC_ISSUER_URL and the provider's discovery URL.`);

  let document: Record<string, unknown>;
  try {
    const body = await readLimitedText(response);
    const parsed: unknown = JSON.parse(body);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid discovery object");
    document = parsed as Record<string, unknown>;
  } catch (error) {
    if (error instanceof OidcDiscoveryError) throw error;
    throw new OidcDiscoveryError("invalid", "The OIDC discovery endpoint did not return a valid JSON document.");
  }

  if (document.issuer !== oidc.issuerUrl)
    throw new OidcDiscoveryError("invalid", "The issuer in the discovery document does not exactly match OIDC_ISSUER_URL.");
  if (!Array.isArray(document.response_types_supported) || !document.response_types_supported.includes("code"))
    throw new OidcDiscoveryError("invalid", "The provider does not advertise the required Authorization Code flow.");
  const algorithms = document.id_token_signing_alg_values_supported;
  if (!Array.isArray(algorithms) || !algorithms.some((alg) => typeof alg === "string" && SAFE_ID_TOKEN_ALGORITHMS.has(alg)))
    throw new OidcDiscoveryError("invalid", "The provider does not advertise a supported asymmetric ID token signing algorithm.");

  const authMethods = document.token_endpoint_auth_methods_supported;
  let authentication: "basic" | "post" = "basic";
  if (Array.isArray(authMethods)) {
    if (authMethods.includes("client_secret_post")) authentication = "post";
    else if (authMethods.includes("client_secret_basic")) authentication = "basic";
    else throw new OidcDiscoveryError("invalid", "The provider must support client_secret_post or client_secret_basic at its token endpoint.");
  }

  // Logout is optional. A malformed optional endpoint must not prevent login.
  let endSessionUrl: string | undefined;
  if (document.end_session_endpoint !== undefined) {
    try {
      endSessionUrl = endpoint(document.end_session_endpoint, "end session endpoint", allowLoopbackHttp);
    } catch {
      // Treat unsafe or malformed logout metadata as unsupported.
    }
  }

  return {
    issuer: oidc.issuerUrl,
    authorizationUrl: endpoint(document.authorization_endpoint, "authorization endpoint", allowLoopbackHttp),
    tokenUrl: endpoint(document.token_endpoint, "token endpoint", allowLoopbackHttp),
    ...(document.userinfo_endpoint !== undefined && { userInfoUrl: endpoint(document.userinfo_endpoint, "userinfo endpoint", allowLoopbackHttp) }),
    jwksUrl: endpoint(document.jwks_uri, "JWKS endpoint", allowLoopbackHttp),
    ...(endSessionUrl && { endSessionUrl }),
    authentication,
    signingAlgorithms: algorithms.filter((alg): alg is string => typeof alg === "string" && SAFE_ID_TOKEN_ALGORITHMS.has(alg)),
  };
}

/** Fetch optional OIDC profile claims with the access token, without logging provider responses or credentials. */
export async function fetchOidcUserInfo(
  userInfoUrl: string,
  accessToken: string,
  fetcher: typeof fetch = fetch,
): Promise<Record<string, unknown> | null> {
  try {
    const response = await fetcher(userInfoUrl, {
      headers: { accept: "application/json", authorization: `Bearer ${accessToken}` },
      redirect: "error",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return null;
    const parsed: unknown = JSON.parse(await readLimitedText(response));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}
