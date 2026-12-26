# MCP: let an AI agent use your Pulse

Pulse serves your data to AI agents (Hermes, Claude Desktop, Cursor, any MCP client) over the
[Model Context Protocol](https://modelcontextprotocol.io). An agent reads your recovery, sleep, strain and
health. It cannot change or log anything, and it sees only your account.

## Connect ChatGPT with OAuth

1. Set `APP_URL=https://pulse.example.com` to your public HTTPS origin (no trailing slash). ChatGPT must be able to reach this server from the internet.
2. In ChatGPT, add a custom connector with server URL `https://pulse.example.com/api/mcp` and authentication **OAuth**.
3. Sign in to Pulse in the browser and choose **Allow** on the consent page. No pasted token is needed.
4. Revoke the connection by client name in **Settings › Agents**.

Pulse serves protected-resource and authorization-server discovery, accepts ChatGPT HTTPS Client ID Metadata Documents,
and uses authorization codes with PKCE S256. Codes expire after 60 seconds; access tokens after one hour. Refresh tokens
rotate on each use and expire 90 days after they were issued. Only hashes are stored. OAuth grants the same read-only
access as a personal token (scope `pulse.read`).
A completed Pulse profile is required to call tools. Google Health OAuth is separate and unchanged.

Protocol reference: [OpenAI authentication documentation](https://developers.openai.com/plugins/build/auth).

## Behind Cloudflare Access

ChatGPT's server must reach the MCP and OAuth protocol endpoints without a Cloudflare browser session. If Access
protects your hostname, create a separate, path-scoped Access application with a Bypass policy for `/api/mcp`,
`/oauth/mcp/token`, `/.well-known/oauth-authorization-server`, `/.well-known/oauth-protected-resource`, and
`/.well-known/oauth-protected-resource/api/mcp`. Keep the remaining application, login, and browser consent paths
under the existing Access policy. Pulse still requires a valid bearer token before any MCP tool runs.

Check discovery returns JSON with your public `APP_URL` as issuer, and a POST to `/api/mcp` without a token returns
401 with `WWW-Authenticate: Bearer resource_metadata=...`, rather than a redirect to Cloudflare login. Rejecting
invalid access tokens and invalid token exchanges is expected.

## Connect with a personal token

1. In Pulse, open **Settings › Agents**, name the agent and tap **Create**.
2. Copy the token (`pulse_…`). It is shown once; Pulse keeps only its SHA-256.
3. Point the agent at `https://<your-pulse-host>/api/mcp` (Streamable HTTP) with the header
   `Authorization: Bearer <token>`.

Hermes (`config.yaml`):

```yaml
mcp_servers:
  pulse:
    url: https://pulse.example.com/api/mcp
    headers:
      Authorization: "Bearer pulse_…"
```

Any client that takes a URL and headers works the same way. Revoke a token in Settings › Agents and that agent is refused
on its next request. A token unused for 90 days stops working, and changing your password removes every token and
connection. Up to 10 tokens per person. With nginx in front, no special proxy settings are needed: the endpoint
answers each request with plain JSON.

## Read your scores from a script

The same personal token reads two exports, so a scheduled job can fetch your data without signing in:

```sh
curl -H "Authorization: Bearer $PULSE_TOKEN" "https://pulse.example.com/export/daily?format=json"
curl -H "Authorization: Bearer $PULSE_TOKEN" "https://pulse.example.com/export/journal?format=csv"
```

`format` is `json` or `csv`. Coach chats are not available this way, and a token in the URL is ignored because URLs end
up in logs.

## Tools

They are the coach's own read tools (`src/server/coach/tools.ts`), with the same inputs and descriptions (the admin
dashboard's wording is not applied: MCP uses the defaults in `texts.ts`).

| Tool | Reads |
|---|---|
| `get_day` | One day: Recovery and its contributors, sleep, Strain and target, stress, Energy Bank, food and what you logged |
| `get_sleep` | One night: need, stages, efficiency, consistency, debt, bedtime planner |
| `get_trend` | One metric over up to 90 days, against the previous window |
| `get_activities`, `get_activity` | Recent workouts; one workout's heart rate, zones and recovery |
| `get_journal_impacts` | How journal behaviours relate to recovery, HRV or sleep |
| `get_health` | Vitals against your ranges, Pulse Age, VO2 max, training load, readiness, recovery time, HRV status |
| `get_report` | The latest weekly or monthly report |
| `get_profile` | Age, sex, max heart rate, time zone, first day with data |
| `get_log` | Meals, moods and symptoms you logged, over up to 14 days |

A metric with no value returns a reason (`calibrating`, `awaiting_sleep_sync`, `band_not_worn`, `no_data`) instead of a
number. Days are your local days.

## Why there are no writes

In the coach chat you tap **Log** before anything is saved. MCP has no such step, and an agent acts on text it reads
elsewhere, so the log tools are not offered here. Log in Pulse, or ask the coach.

## Security

- A token resolves to one user. Every tool is built for that user alone; the agent never names a user.
- Tokens are random (256 bits), stored hashed, never logged, and shown once.
- Anyone holding a token can read your health data. Treat it like a password and give each agent
  its own so you can revoke one without the others.
- When data is older than ten minutes, a tool waits up to 20 seconds for a sync, then answers from what is stored.
- Serve Pulse over HTTPS: the token is a bearer credential.
