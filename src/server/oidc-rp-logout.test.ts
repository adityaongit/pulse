import { describe, expect, it } from "vitest";
import { newLogoutState, sameOriginLogout, validLogoutState } from "./oidc-rp-logout";

describe("RP logout state and request origin", () => {
  it("accepts only a matching, unexpired state", () => {
    const now = Date.now();
    const state = newLogoutState();
    expect(validLogoutState(state, state, now)).toBe(true);
    expect(validLogoutState(state, undefined, now)).toBe(false);
    expect(validLogoutState(state, newLogoutState(), now)).toBe(false);
    expect(validLogoutState(state, state, now + 301_000)).toBe(false);
    expect(validLogoutState(state, state, now - 61_000)).toBe(false);
    expect(validLogoutState(state, "é".repeat(state.length), now)).toBe(false);
  });
  it("rejects requests from a different origin even when same-site", () => {
    const req = (headers: Record<string, string>) => new Request("https://pulse.example/logout", { method: "POST", headers });
    expect(sameOriginLogout(req({ origin: "https://pulse.example", "sec-fetch-site": "same-origin" }), "https://pulse.example")).toBe(true);
    expect(sameOriginLogout(req({}), "https://pulse.example")).toBe(false);
    expect(sameOriginLogout(req({ "sec-fetch-site": "same-origin" }), "https://pulse.example")).toBe(true);
    expect(sameOriginLogout(req({ origin: "https://other.example", "sec-fetch-site": "same-site" }), "https://pulse.example")).toBe(false);
    expect(sameOriginLogout(req({ origin: "https://other.example" }), "https://pulse.example")).toBe(false);
  });
});
