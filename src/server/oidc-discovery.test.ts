import { describe, expect, it, vi } from "vitest";
import { parseConfig } from "./config";
import { getOidcDiscoveryState, loadOidcDiscovery, OidcDiscoveryError, oidcDiscoveryUrl, setOidcDiscoveryState } from "./oidc-discovery";

const config = parseConfig({
  DATA_SOURCE: "google",
  GOOGLE_CLIENT_ID: "google-id",
  GOOGLE_CLIENT_SECRET: "google-secret",
  OIDC_ENABLED: "true",
  OIDC_ISSUER_URL: "https://id.example.test/realms/pulse",
  OIDC_CLIENT_ID: "pulse",
  OIDC_CLIENT_SECRET: "oidc-secret",
}).oidc;

const metadata = {
  issuer: config.issuerUrl,
  authorization_endpoint: "https://id.example.test/authorize",
  token_endpoint: "https://id.example.test/token",
  userinfo_endpoint: "https://id.example.test/userinfo",
  jwks_uri: "https://id.example.test/jwks",
  response_types_supported: ["code"],
  id_token_signing_alg_values_supported: ["RS256", "none"],
  token_endpoint_auth_methods_supported: ["client_secret_basic"],
};

const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const fetcher = (body: unknown, status = 200) => vi.fn(async () => response(body, status));

describe("OIDC discovery", () => {
  it("discovers a safe optional logout endpoint without breaking login for malformed metadata", async () => {
    await expect(loadOidcDiscovery(config, fetcher({ ...metadata, end_session_endpoint: "https://id.example.test/logout" })))
      .resolves.toMatchObject({ endSessionUrl: "https://id.example.test/logout" });
    const unsafe = await loadOidcDiscovery(config, fetcher({ ...metadata, end_session_endpoint: "http://attacker.example/logout" }));
    expect(unsafe.endSessionUrl).toBeUndefined();
  });

  it("loads standard endpoints and chooses a supported client authentication method", async () => {
    const fetch = fetcher(metadata);
    await expect(loadOidcDiscovery(config, fetch)).resolves.toEqual({
      issuer: config.issuerUrl,
      authorizationUrl: metadata.authorization_endpoint,
      tokenUrl: metadata.token_endpoint,
      userInfoUrl: metadata.userinfo_endpoint,
      jwksUrl: metadata.jwks_uri,
      authentication: "basic",
      signingAlgorithms: ["RS256"],
    });
    expect(fetch).toHaveBeenCalledWith(oidcDiscoveryUrl(config.issuerUrl!), expect.objectContaining({ redirect: "error" }));
  });

  it("rejects issuer confusion, missing code flow, and providers without asymmetric ID-token signatures", async () => {
    await expect(loadOidcDiscovery(config, fetcher({ ...metadata, issuer: "https://other.example.test" }))).rejects.toThrow(/exactly match/);
    await expect(loadOidcDiscovery(config, fetcher({ ...metadata, response_types_supported: ["token"] }))).rejects.toThrow(/Authorization Code/);
    await expect(loadOidcDiscovery(config, fetcher({ ...metadata, id_token_signing_alg_values_supported: ["none", "HS256"] }))).rejects.toThrow(/asymmetric/);
  });

  it("rejects public HTTP, credentials, and malformed discovery endpoints", async () => {
    await expect(loadOidcDiscovery(config, fetcher({ ...metadata, jwks_uri: "http://10.0.0.1/jwks" }))).rejects.toThrow(/HTTPS/);
    await expect(loadOidcDiscovery(config, fetcher({ ...metadata, token_endpoint: "https://user:pass@id.example.test/token" }))).rejects.toThrow(/credentials/);
    await expect(loadOidcDiscovery(config, fetcher({ ...metadata, authorization_endpoint: "not a URL" }))).rejects.toThrow(/invalid authorization endpoint/);
  });

  it("caps the discovery response body", async () => {
    await expect(loadOidcDiscovery(config, vi.fn(async () => new Response("x".repeat(1_000_001)))))
      .rejects.toThrow(/larger than 1 MB/);
  });

  it("separates unavailable providers from invalid configuration and fails closed", async () => {
    await expect(loadOidcDiscovery(config, vi.fn(async () => { throw new Error("offline"); })))
      .rejects.toMatchObject({ kind: "unavailable" } satisfies Partial<OidcDiscoveryError>);
    await expect(loadOidcDiscovery(config, fetcher({ error: "not_found" }, 404)))
      .rejects.toMatchObject({ kind: "invalid" } satisfies Partial<OidcDiscoveryError>);
    await expect(loadOidcDiscovery(config, fetcher({}, 503)))
      .rejects.toMatchObject({ kind: "unavailable" } satisfies Partial<OidcDiscoveryError>);
    setOidcDiscoveryState({ status: "invalid", message: "bad issuer" });
    expect(getOidcDiscoveryState()).toEqual({ status: "invalid", message: "bad issuer" });
  });

  it("accepts loopback HTTP only for local development providers", async () => {
    const localConfig = parseConfig({
      DATA_SOURCE: "google",
      GOOGLE_CLIENT_ID: "google-id",
      GOOGLE_CLIENT_SECRET: "google-secret",
      OIDC_ENABLED: "true",
      OIDC_ISSUER_URL: "http://127.0.0.1:8080",
      OIDC_CLIENT_ID: "pulse",
      OIDC_CLIENT_SECRET: "oidc-secret",
    }).oidc;
    const localMetadata = {
      ...metadata,
      issuer: localConfig.issuerUrl,
      authorization_endpoint: "http://127.0.0.1:8080/authorize",
      token_endpoint: "http://127.0.0.1:8080/token",
      jwks_uri: "http://127.0.0.1:8080/jwks",
    };
    await expect(loadOidcDiscovery(localConfig, fetcher(localMetadata))).resolves.toMatchObject({ authentication: "basic" });
  });
});
