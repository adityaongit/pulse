// The MCP server for one signed-in user: the coach's own read tools (../coach/tools.ts), registered with the same input
// schemas and descriptions, so the coach and MCP clients never drift. The tools are closed over the user's QueryCtx; a
// client never names a user.
//
// The log tools are left out: in the chat the user taps Log before one runs, and an MCP client has no such step. A text
// the agent reads (a meal name, a web page) must not be able to write to someone's health record.
//
// An agent can't press Sync now, so each tool first syncs the user when their last sync is older than SYNC_MAX_AGE_MS,
// waiting at most SYNC_WAIT_MS before it answers from what is stored.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { z } from "zod";
import { isLogTool } from "@/lib/log";
import { APP_VERSION } from "../queries/settings";
import type { QueryCtx } from "../queries/common";
import { coachTools } from "../coach/tools";
import { syncIfStale } from "../worker";

const SYNC_MAX_AGE_MS = 10 * 60_000;
const SYNC_WAIT_MS = 20_000;

const INSTRUCTIONS =
  "Pulse: one person's recovery, strain, sleep and health data from their own Pulse server, read only. The tools return digests of what the app shows; " +
  "a metric without a value carries a reason (calibrating, awaiting_sleep_sync, band_not_worn, no_data) instead of a number: say so, never guess. " +
  "Days are the person's local days. Nothing here can change or log anything.";

/** What an MCP call needs of a coach tool: AI SDK 7 tools whose input is a zod object and whose output is plain data. */
type CoachTool = { description: string; inputSchema: z.ZodObject; execute: (input: never, options: never) => Promise<unknown> };

export function createMcpServer(ctx: QueryCtx): McpServer {
  const server = new McpServer({ name: "pulse", version: APP_VERSION }, { instructions: INSTRUCTIONS });
  for (const [name, tool] of Object.entries(coachTools(ctx)) as unknown as [string, CoachTool][]) {
    if (isLogTool(name)) continue;
    server.registerTool(
      name,
      { description: tool.description, inputSchema: tool.inputSchema, annotations: { readOnlyHint: true } },
      async (args: object) => {
        await syncIfStale(ctx.userId, { maxAgeMs: SYNC_MAX_AGE_MS, timeoutMs: SYNC_WAIT_MS });
        try {
          const out = await tool.execute(args as never, { toolCallId: `mcp-${name}`, messages: [] } as never);
          return { content: [{ type: "text" as const, text: JSON.stringify(out) }] };
        } catch (e) {
          // Name only: a database error can echo the query and its parameters.
          console.warn(`[mcp] ${name} failed: ${e instanceof Error ? e.name : "error"}`);
          return { isError: true, content: [{ type: "text" as const, text: "The tool failed. Try again." }] };
        }
      },
    );
  }
  return server;
}
