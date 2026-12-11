import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWTPayload } from "jose";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { logoutKeySet, OidcLogoutKeysUnavailable, verifyLogoutToken } from "./oidc-logout-token";
import type { OidcDiscoveryMetadata } from "./oidc-discovery";

const issuer = "https://identity.example";
const client = "pulse";
const event = "http://schemas.openid.net/event/backchannel-logout";
const metadata: OidcDiscoveryMetadata = {
  issuer, authorizationUrl: `${issuer}/authorize`, tokenUrl: `${issuer}/token`,
  jwksUrl: `${issuer}/jwks`, authentication: "basic", signingAlgorithms: ["RS256"],
};
let privateKey: Awaited<ReturnType<typeof generateKeyPair>>["privateKey"];
let keys: ReturnType<typeof createLocalJWKSet>;

beforeAll(async () => {
  const pair = await generateKeyPair("RS256");
  privateKey = pair.privateKey;
  keys = createLocalJWKSet({ keys: [{ ...await exportJWK(pair.publicKey), kid: "one", alg: "RS256" }] });
});

async function signed(overrides: JWTPayload = {}, header: Record<string, string> = {}) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ iss: issuer, aud: client, iat: now, exp: now + 300, jti: "unique", sub: "user", events: { [event]: {} }, ...overrides })
    .setProtectedHeader({ alg: "RS256", kid: "one", ...header }).sign(privateKey);
}

describe("back-channel logout token verification", () => {
  it("accepts subject, session, and both together", async () => {
    await expect(verifyLogoutToken(await signed(), metadata, client, keys)).resolves.toMatchObject({ subject: "user" });
    await expect(verifyLogoutToken(await signed({ sub: undefined, sid: "session" }), metadata, client, keys)).resolves.toMatchObject({ sid: "session" });
    await expect(verifyLogoutToken(await signed({ sid: "session" }), metadata, client, keys)).resolves.toMatchObject({ subject: "user", sid: "session" });
  });

  it.each([
    { iss: "https://wrong.example" }, { aud: "other" }, { iat: 1 }, { iat: 4_000_000_000 }, { exp: 1 },
    { jti: undefined }, { jti: "" }, { sub: undefined }, { sid: "" }, { nonce: "" },
    { events: {} }, { events: { [event]: null } }, { events: { [event]: [] } },
    { aud: [client, "other"] }, { azp: "other" },
  ])("rejects invalid claims %#", async (claims) => {
    await expect(verifyLogoutToken(await signed(claims), metadata, client, keys)).rejects.toThrow();
  });

  it("rejects an incorrect signing key, unadvertised algorithms, and a conflicting token type", async () => {
    const other = await generateKeyPair("RS256");
    const wrongKeys = createLocalJWKSet({ keys: [{ ...await exportJWK(other.publicKey), kid: "one", alg: "RS256" }] });
    await expect(verifyLogoutToken(await signed(), metadata, client, wrongKeys)).rejects.toThrow();
    await expect(verifyLogoutToken(await signed(), { ...metadata, signingAlgorithms: ["ES256"] }, client, keys)).rejects.toThrow();
    await expect(verifyLogoutToken(await signed({}, { typ: "JWT" }), metadata, client, keys)).resolves.toMatchObject({ subject: "user" });
    await expect(verifyLogoutToken(await signed({}, { typ: "at+jwt" }), metadata, client, keys)).rejects.toThrow();
  });

  it("reloads trusted JWKS after its cooldown when the provider rotates keys", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    const first = await generateKeyPair("RS256");
    const second = await generateKeyPair("RS256");
    const firstJwk = { ...await exportJWK(first.publicKey), kid: "first", alg: "RS256", use: "sig" };
    const secondJwk = { ...await exportJWK(second.publicKey), kid: "second", alg: "RS256", use: "sig" };
    let active = [firstJwk];
    const fetch = vi.fn(async () => Response.json({ keys: active }));
    vi.stubGlobal("fetch", fetch);
    const remote = logoutKeySet(metadata);
    const now = Math.floor(Date.now() / 1000);
    const make = (key: typeof first.privateKey, kid: string, jti: string, iat: number) => new SignJWT({
      iss: issuer, aud: client, sub: "user", iat, exp: iat + 120, jti, events: { [event]: {} },
    }).setProtectedHeader({ alg: "RS256", kid }).sign(key);
    try {
      await verifyLogoutToken(await make(first.privateKey, "first", "before-rotation", now), metadata, client, remote);
      active = [secondJwk];
      vi.setSystemTime(Date.now() + 31_000);
      const rotatedAt = Math.floor(Date.now() / 1000);
      await expect(verifyLogoutToken(await make(second.privateKey, "second", "after-rotation", rotatedAt), metadata, client, remote))
        .resolves.toMatchObject({ subject: "user" });
      expect(fetch).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it("distinguishes a trusted JWKS outage from an invalid logout token", async () => {
    const fetcher = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      expect(init?.redirect).toBe("error");
      throw new Error("offline");
    });
    vi.stubGlobal("fetch", fetcher);
    try {
      await expect(verifyLogoutToken(await signed(), metadata, client, logoutKeySet(metadata)))
        .rejects.toBeInstanceOf(OidcLogoutKeysUnavailable);
      expect(fetcher).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
