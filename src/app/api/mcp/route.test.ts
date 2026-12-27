// POST /api/mcp: who gets through (a personal access token, nothing else), that a token reaches only its own user's data
// through the coach's own read tools, and that nothing over MCP can write.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db";
import { loggedEntries, profile } from "@/server/db/schema";
import { coachTools } from "@/server/coach/tools";
import { createToken, revokeToken, listTokens } from "@/server/mcp/tokens";
import { createCode, exchangeToken, revokeOAuthGrant } from "@/server/mcp/oauth";
import { createHash } from "node:crypto";
import { ctxFor, seeded, NOW, TZ, USER, addUser } from "@/server/testing";
import * as route from "./route";

const { POST } = route;

const h = vi.hoisted(() => ({ ctxFails: false, readFails: false }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/worker", () => ({ requestSync: vi.fn(), syncIfStale: vi.fn(async () => {}) }));
vi.mock("@/server/queries/common", async (orig) => {
  const real = await orig<typeof import("@/server/queries/common")>();
  return { ...real, ctxOf: (...a: Parameters<typeof real.ctxOf>) => (h.ctxFails ? Promise.reject(new Error("connection lost")) : real.ctxOf(...a)) };
});
vi.mock("@/server/queries/reports", async (orig) => {
  const real = await orig<typeof import("@/server/queries/reports")>();
  return { ...real, getReport: (...a: Parameters<typeof real.getReport>) => (h.readFails ? Promise.reject(new Error("select … params: secret-value")) : real.getReport(...a)) };
});

const HEADERS = { "content-type": "application/json", accept: "application/json, text/event-stream" };
const call = (token: string | null, method: string, params?: unknown, id = 1) =>
  POST(new Request("http://localhost/api/mcp", { method: "POST", headers: { ...HEADERS, ...(token && { authorization: `Bearer ${token}` }) }, body: JSON.stringify({ jsonrpc: "2.0", id, method, params }) }));
const tool = async (token: string, name: string, args: object = {}) => {
  const res = await call(token, "tools/call", { name, arguments: args });
  expect(res.status).toBe(200);
  const { result } = (await res.json()) as { result: { isError?: boolean; content: { text: string }[] } };
  return { isError: !!result.isError, text: result.content[0].text, json: result.isError ? null : JSON.parse(result.content[0].text) };
};

let db: Db;
let other: number;
let mine: string;
let theirs: string;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW * 1000 });
  db = await seeded();
  await db.insert(profile).values({ userId: USER, birthDate: "1990-01-01", sex: "male", maxHr: 183, timeZone: TZ, updatedAt: 0 }).onConflictDoNothing();
  other = await addUser(db, "other@pulse.test");
  // A woman in New York with no data of her own: nothing of user 1's may show up for her.
  await db.insert(profile).values({ userId: other, birthDate: "1977-07-07", sex: "female", maxHr: 199, timeZone: "America/New_York", updatedAt: 0 });
  mine = await createToken(db, USER, "mine");
  theirs = await createToken(db, other, "theirs");
});
afterAll(() => vi.useRealTimers());

describe("authentication", () => {
  it("refuses a missing, malformed, unknown or revoked token with a 401 JSON-RPC error, before any tool runs", async () => {
    const revoked = await createToken(db, USER, "revoked");
    await revokeToken(db, USER, (await listTokens(db, USER)).find((t) => t.name === "revoked")!.id);
    for (const auth of [undefined, "", "Bearer", "Bearer pulse_unknown", `Bearer ${revoked}`, `Basic ${mine}`, `Bearer ${mine.slice(6)}`, `Bearer ${mine} x`]) {
      const res = await POST(new Request("http://localhost/api/mcp", { method: "POST", headers: { ...HEADERS, ...(auth !== undefined && { authorization: auth }) }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) }));
      expect(res.status, String(auth)).toBe(401);
      expect(res.headers.get("www-authenticate")).toBe('Bearer resource_metadata="http://localhost/.well-known/oauth-protected-resource", scope="pulse.read"');
      expect(await res.json()).toMatchObject({ jsonrpc: "2.0", error: { code: -32000 }, id: null });
    }
  });

  it("is POST only: no stream and no session to end, so Next answers GET and DELETE with 405", () => {
    expect(Object.keys(route)).toEqual(["POST"]);
  });

  it("a user whose profile isn't set up yet gets a 409", async () => {
    const bare = await createToken(db, await addUser(db, "bare@pulse.test"), "bare");
    expect((await call(bare, "tools/list")).status).toBe(409);
  });

  it("a failing database is a server error, not a request to finish setting up the profile", async () => {
    h.ctxFails = true;
    try {
      await expect(call(mine, "tools/list")).rejects.toThrow("connection lost");
    } finally {
      h.ctxFails = false;
    }
  });
});

describe("protocol", () => {
  it("initialize names the server and offers tools", async () => {
    const res = await call(mine, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
    expect(res.status).toBe(200);
    const { result } = await res.json();
    expect(result).toMatchObject({ serverInfo: { name: "pulse" }, capabilities: { tools: {} } });
    expect(result.instructions).toContain("read only");
  });

  it("lists exactly the coach's read tools with the coach's input schemas, so the two cannot drift", async () => {
    const { result } = await (await call(mine, "tools/list")).json();
    const coach = coachTools(ctxFor(db));
    expect(result.tools.map((t: { name: string }) => t.name)).toEqual(Object.keys(coach).filter((n) => !n.startsWith("log_")));
    const day = result.tools.find((t: { name: string }) => t.name === "get_day");
    expect(day.description).toBe(coach.get_day.description);
    expect(day.inputSchema.properties.day.description).toBe("User-local calendar day; omit for today. Future requests resolve to today; check the returned day.");
    expect(day.annotations).toMatchObject({ readOnlyHint: true });
  });

  it("offers no log tool, on any profile, and refuses one called by name", async () => {
    for (const token of [mine, theirs]) {
      const { result } = await (await call(token, "tools/list")).json();
      expect(result.tools.filter((t: { name: string }) => t.name.startsWith("log_"))).toEqual([]);
      const r = await (await call(token, "tools/call", { name: "log_water", arguments: { ml: 250 } })).json();
      expect(r.result?.isError ?? !!r.error).toBe(true);
    }
    expect(await db.select().from(loggedEntries)).toEqual([]);
  });

  it("a tool that throws answers a generic error: nothing of the exception reaches the agent, and the log gets its name only", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    h.readFails = true;
    try {
      expect(await tool(mine, "get_report")).toMatchObject({ isError: true, text: "The tool failed. Try again." });
      expect(warn.mock.calls).toEqual([["[mcp] get_report failed: Error"]]);
    } finally {
      h.readFails = false;
      warn.mockRestore();
    }
  });

  it("an unknown tool and bad arguments are errors, not crashes", async () => {
    const unknown = await (await call(mine, "tools/call", { name: "delete_everything", arguments: {} })).json();
    expect(unknown.result?.isError ?? !!unknown.error).toBe(true);
    const bad = await tool(mine, "get_activities", { days: 0 });
    expect(bad.isError).toBe(true);
    expect(await db.select().from(loggedEntries)).toEqual([]);
  });
});

describe("one request, one user", () => {
  it("a token returns its own user's data and never another's", async () => {
    const mineSleep = await tool(mine, "get_sleep", { day: "2026-10-02" });
    expect(mineSleep.json).toMatchObject({ day: "2026-10-02", timeZone: TZ });
    expect(mineSleep.json.asleepMinutes.value).toBeGreaterThan(0);
    expect((await tool(mine, "get_profile")).json).toMatchObject({ sex: "male", maxHr: 183, timeZone: TZ, firstDayWithData: "2026-04-06" });

    const theirProfile = (await tool(theirs, "get_profile")).json;
    expect(theirProfile).toMatchObject({ sex: "female", maxHr: 199, timeZone: "America/New_York", firstDayWithData: null });
    const theirSleep = await tool(theirs, "get_sleep", { day: "2026-10-02" });
    expect(theirSleep.json.timeZone).toBe("America/New_York");
    expect(theirSleep.json.asleepMinutes.value).toBeNull();
    for (const name of ["get_day", "get_activities", "get_health", "get_report"] as const) {
      const out = await tool(theirs, name);
      expect(out.isError, name).toBe(false);
      expect(out.text, name).not.toContain("RUNNING");
    }
    expect((await tool(theirs, "get_activities", { days: 90 })).json.workouts).toEqual([]);
    // The seeded user does have workouts, and their ids don't open for the other user.
    const workouts = (await tool(mine, "get_activities", { days: 90 })).json.workouts as { id: string }[];
    expect(workouts.length).toBeGreaterThan(0);
    expect((await tool(theirs, "get_activity", { id: workouts[0].id })).json).toMatchObject({ workout: null, reason: "no_data" });
    expect((await tool(mine, "get_activity", { id: workouts[0].id })).json.workout.id).toBe(workouts[0].id);
  });

  it("returns what the coach's own tools return", async () => {
    const coach = coachTools(ctxFor(db));
    const direct = await coach.get_day.execute!({ day: "2026-10-02" }, { toolCallId: "t", messages: [] } as never);
    expect((await tool(mine, "get_day", { day: "2026-10-02" })).json).toEqual(JSON.parse(JSON.stringify(direct)));
  });

  it("revoking a token stops that agent at once", async () => {
    const t = await createToken(db, USER, "short-lived");
    expect((await call(t, "tools/list")).status).toBe(200);
    await revokeToken(db, USER, (await listTokens(db, USER)).find((x) => x.name === "short-lived")!.id);
    expect((await call(t, "tools/list")).status).toBe(401);
  });
});


it("OAuth reaches only its user's tools and revocation makes the next call 401", async () => {
  const clientId = "https://chatgpt.com/oauth/client.json";
  const resource = "http://localhost/api/mcp";
  const redirectUri = "https://chatgpt.com/connector_platform_oauth_redirect";
  const verifier = "a".repeat(43);
  const code = await createCode(db, other, { clientId, clientName: "ChatGPT", redirectUri, resource, codeChallenge: createHash("sha256").update(verifier).digest("base64url") });
  const result = await exchangeToken(db, new URLSearchParams({ grant_type: "authorization_code", client_id: clientId, resource, redirect_uri: redirectUri, code, code_verifier: verifier }), resource);
  if (!("access_token" in result)) throw new Error("Exchange failed");
  expect((await call(result.access_token, "tools/list")).status).toBe(200);
  expect((await tool(result.access_token, "get_profile")).json).toMatchObject({ sex: "female", maxHr: 199 });
  expect((await tool(result.access_token, "get_sleep", { day: "2026-10-02" })).json.asleepMinutes.value).toBeNull();
  await revokeOAuthGrant(db, other, clientId);
  expect((await call(result.access_token, "tools/list")).status).toBe(401);
  expect((await call(mine, "tools/list")).status).toBe(200);
});
