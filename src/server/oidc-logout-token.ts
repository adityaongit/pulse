import { createRemoteJWKSet, customFetch, jwtVerify, type JWTVerifyGetKey } from "jose";
import type { OidcDiscoveryMetadata } from "./oidc-discovery";

const EVENT = "http://schemas.openid.net/event/backchannel-logout";
const MAX_AGE_SECONDS = 300;
const CLOCK_SKEW_SECONDS = 60;

export type LogoutIdentity = { issuer: string; subject?: string; sid?: string; jti: string; issuedAt: number };

export class OidcLogoutKeysUnavailable extends Error {
  constructor() {
    super("OIDC signing keys are unavailable");
    this.name = "OidcLogoutKeysUnavailable";
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function nonempty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 2048;
}

/** Use only the JWKS endpoint from validated discovery; reuse the resolver to retain its key cache. */
export function logoutKeySet(metadata: OidcDiscoveryMetadata): JWTVerifyGetKey {
  return createRemoteJWKSet(new URL(metadata.jwksUrl), {
    timeoutDuration: 5000,
    cooldownDuration: 30_000,
    [customFetch]: async (url, options) => {
      try {
        const response = await fetch(url, { ...options, redirect: "error" });
        if (response.status !== 200 || !response.body) throw new OidcLogoutKeysUnavailable();
        const reader = response.body.getReader();
        const chunks: Uint8Array[] = [];
        let size = 0;
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done) break;
          size += chunk.value.byteLength;
          if (size > 1_000_000) {
            await reader.cancel();
            throw new OidcLogoutKeysUnavailable();
          }
          chunks.push(chunk.value);
        }
        const json = JSON.parse(new TextDecoder().decode(Buffer.concat(chunks)));
        if (!record(json) || !Array.isArray(json.keys)) throw new OidcLogoutKeysUnavailable();
        return Response.json(json);
      } catch (error) {
        if (error instanceof OidcLogoutKeysUnavailable) throw error;
        throw new OidcLogoutKeysUnavailable();
      }
    },
  });
}

/** Verifies a signed back-channel logout token. Replay protection must be enforced transactionally by the caller. */
export async function verifyLogoutToken(
  token: string,
  metadata: OidcDiscoveryMetadata,
  clientId: string,
  keys: JWTVerifyGetKey,
): Promise<LogoutIdentity> {
  if (token.length > 16_384 || metadata.signingAlgorithms.length === 0) throw new Error("Invalid logout token");
  const { payload, protectedHeader } = await jwtVerify(token, keys, {
    issuer: metadata.issuer,
    audience: clientId,
    algorithms: metadata.signingAlgorithms,
    requiredClaims: ["iss", "aud", "iat", "exp", "jti"],
    maxTokenAge: MAX_AGE_SECONDS,
    clockTolerance: CLOCK_SKEW_SECONDS,
  });
  const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (
    (protectedHeader.typ !== undefined && !["jwt", "application/jwt", "logout+jwt", "application/logout+jwt"].includes(protectedHeader.typ.toLowerCase())) ||
    (audiences.length > 1 && payload.azp !== clientId) ||
    (payload.azp !== undefined && payload.azp !== clientId) ||
    !nonempty(payload.jti) ||
    (payload.sub !== undefined && !nonempty(payload.sub)) ||
    (payload.sid !== undefined && !nonempty(payload.sid)) ||
    (!nonempty(payload.sub) && !nonempty(payload.sid)) ||
    Object.hasOwn(payload, "nonce") ||
    !record(payload.events) || !record(payload.events[EVENT]) ||
    typeof payload.iat !== "number"
  ) throw new Error("Invalid logout token");
  return {
    issuer: metadata.issuer,
    ...(nonempty(payload.sub) && { subject: payload.sub }),
    ...(nonempty(payload.sid) && { sid: payload.sid }),
    jti: payload.jti,
    issuedAt: payload.iat,
  };
}
