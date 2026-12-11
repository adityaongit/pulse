import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

const port = Number(process.env.PULSE_E2E_OIDC_PORT ?? 3399);
const issuer = process.env.PULSE_E2E_OIDC_ISSUER ?? `http://127.0.0.1:${port}`;

const identities = new Map([
  ["registration-361", { label: "E2E OIDC registration 361", sub: "registration-361", email: "oidc-registration-361@pulse.test", name: "E2E Registration 361" }],
  ["registration-1440", { label: "E2E OIDC registration 1440", sub: "registration-1440", email: "oidc-registration-1440@pulse.test", name: "E2E Registration 1440" }],
  ["link-361", { label: "E2E linked identity 361", sub: "linked-identity-361", email: "oidc-link-361@pulse.test", name: "E2E Linked Identity 361" }],
  ["link-1440", { label: "E2E linked identity 1440", sub: "linked-identity-1440", email: "oidc-link-1440@pulse.test", name: "E2E Linked Identity 1440" }],
  ["owner", { label: "E2E first server owner", sub: "first-server-owner", email: "owner@pulse.test", name: "E2E Pulse Owner" }],
  ["only-1440", { label: "E2E OIDC member 1440", sub: "oidc-only-member-1440", email: "oidc-only-1440@pulse.test", name: "E2E OIDC Member 1440" }],
]);

const codes = new Map();
const accessTokens = new Map();
const { privateKey, publicKey } = await generateKeyPair("RS256");
const publicJwk = { ...(await exportJWK(publicKey)), use: "sig", alg: "RS256", kid: "pulse-e2e-oidc" };

function sendJson(res, status, value) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(value));
}

function sendHtml(res, status, value) {
  res.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" });
  res.end(value);
}

async function readForm(req) {
  let body = "";
  for await (const chunk of req) body += chunk;
  return new URLSearchParams(body);
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

function safeCallback(value) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" && url.hostname === "localhost" && [3303, 3304].includes(Number(url.port)) && url.pathname === "/api/auth/callback/oidc";
  } catch {
    return false;
  }
}

function safeLogoutCallback(value) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" && url.hostname === "localhost" && [3303, 3304].includes(Number(url.port)) && url.pathname === "/oidc/logout/callback";
  } catch {
    return false;
  }
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", issuer);

    if (req.method === "GET" && url.pathname === "/healthz") {
      res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
      res.end("ok");
      return;
    }

    if (req.method === "GET" && url.pathname === "/.well-known/openid-configuration") {
      sendJson(res, 200, {
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        end_session_endpoint: `${issuer}/logout`,
        token_endpoint: `${issuer}/token`,
        userinfo_endpoint: `${issuer}/userinfo`,
        jwks_uri: `${issuer}/jwks`,
        response_types_supported: ["code"],
        response_modes_supported: ["query"],
        subject_types_supported: ["public"],
        id_token_signing_alg_values_supported: ["RS256"],
        token_endpoint_auth_methods_supported: ["client_secret_basic", "client_secret_post"],
        scopes_supported: ["openid", "profile", "email"],
        code_challenge_methods_supported: ["S256"],
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/logout") {
      const callback = url.searchParams.get("post_logout_redirect_uri") ?? "";
      const state = url.searchParams.get("state") ?? "";
      if (
        url.searchParams.get("client_id") !== "e2e-pulse-client" ||
        !safeLogoutCallback(callback) || !state || state.length > 256
      ) {
        sendHtml(res, 400, "<!doctype html><title>Invalid request</title><p>Invalid synthetic OIDC logout request.</p>");
        return;
      }
      const returnTo = new URL(callback);
      returnTo.searchParams.set("state", state);
      res.writeHead(303, { location: returnTo.href, "cache-control": "no-store" });
      res.end();
      return;
    }

    if (req.method === "GET" && url.pathname === "/jwks") {
      sendJson(res, 200, { keys: [publicJwk] });
      return;
    }

    if (req.method === "GET" && url.pathname === "/authorize") {
      const callback = url.searchParams.get("redirect_uri") ?? "";
      if (!safeCallback(callback) || !url.searchParams.get("client_id") || !url.searchParams.get("state") || !url.searchParams.get("nonce")) {
        sendHtml(res, 400, "<!doctype html><title>Invalid request</title><p>Invalid synthetic OIDC authorization request.</p>");
        return;
      }

      const hidden = (name, value) => `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`;
      const choices = [...identities].map(([id, identity]) => `
        <form method="post" action="/authorize/approve" class="identity">
          ${hidden("identity", id)}
          ${hidden("redirect_uri", callback)}
          ${hidden("state", url.searchParams.get("state") ?? "")}
          ${hidden("nonce", url.searchParams.get("nonce") ?? "")}
          ${hidden("client_id", url.searchParams.get("client_id") ?? "")}
          ${hidden("code_challenge", url.searchParams.get("code_challenge") ?? "")}
          ${hidden("code_challenge_method", url.searchParams.get("code_challenge_method") ?? "")}
          <button type="submit">Continue as ${escapeHtml(identity.label)}</button>
          <span>${escapeHtml(identity.email)}</span>
        </form>`).join("");

      sendHtml(res, 200, `<!doctype html>
        <html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
        <title>Pulse test identity provider</title>
        <style>
          *{box-sizing:border-box}body{margin:0;min-height:100vh;background:#f4f4f1;color:#20211f;font:16px/1.5 system-ui,sans-serif;display:grid;place-items:center;padding:24px}
          main{width:min(100%,440px);padding:28px;background:white;border:1px solid #deded8;border-radius:20px;box-shadow:0 12px 40px #20211f12}
          h1{font-size:24px;line-height:1.2;margin:0 0 8px}p{margin:0 0 22px;color:#686963}.identity{display:grid;gap:6px;padding:12px 0;border-top:1px solid #e8e8e2}
          button{min-height:48px;padding:10px 14px;border:0;border-radius:12px;background:#1f201e;color:white;font:600 15px system-ui,sans-serif;text-align:left;cursor:pointer}
          span{padding-left:4px;color:#77786f;font-size:13px;overflow-wrap:anywhere}
        </style></head><body><main><h1>Synthetic OIDC provider</h1><p>Choose a test identity for this local Playwright run.</p>${choices}</main></body></html>`);
      return;
    }

    if (req.method === "POST" && url.pathname === "/authorize/approve") {
      const form = await readForm(req);
      const identity = identities.get(form.get("identity") ?? "");
      const callback = form.get("redirect_uri") ?? "";
      const state = form.get("state") ?? "";
      const nonce = form.get("nonce") ?? "";
      if (!identity || !safeCallback(callback) || !state || !nonce || form.get("code_challenge_method") !== "S256") {
        sendHtml(res, 400, "<!doctype html><title>Invalid request</title><p>Invalid synthetic OIDC approval.</p>");
        return;
      }
      const code = randomBytes(24).toString("base64url");
      codes.set(code, {
        identity,
        callback,
        state,
        nonce,
        clientId: form.get("client_id") ?? "",
        challenge: form.get("code_challenge") ?? "",
      });
      const returnTo = new URL(callback);
      returnTo.searchParams.set("code", code);
      returnTo.searchParams.set("state", state);
      res.writeHead(303, { location: returnTo.href, "cache-control": "no-store" });
      res.end();
      return;
    }

    if (req.method === "POST" && url.pathname === "/token") {
      const form = await readForm(req);
      const code = codes.get(form.get("code") ?? "");
      const verifier = form.get("code_verifier") ?? "";
      const challenge = createHash("sha256").update(verifier).digest("base64url");
      const basicAuth = req.headers.authorization?.match(/^Basic\s+(.+)$/i)?.[1];
      const basicClientId = basicAuth ? Buffer.from(basicAuth, "base64").toString("utf8").split(":", 1)[0] : null;
      if (
        !code ||
        code.used ||
        form.get("grant_type") !== "authorization_code" ||
        form.get("redirect_uri") !== code.callback ||
        (form.get("client_id") ?? basicClientId) !== code.clientId ||
        challenge !== code.challenge
      ) {
        sendJson(res, 400, { error: "invalid_grant" });
        return;
      }
      code.used = true;
      const now = Math.floor(Date.now() / 1000);
      const idToken = await new SignJWT({
        email: code.identity.email,
        email_verified: true,
        name: code.identity.name,
        nonce: code.nonce,
      })
        .setProtectedHeader({ alg: "RS256", kid: "pulse-e2e-oidc" })
        .setIssuer(issuer)
        .setAudience(code.clientId)
        .setSubject(code.identity.sub)
        .setIssuedAt(now)
        .setExpirationTime(now + 300)
        .sign(privateKey);
      const accessToken = randomUUID();
      accessTokens.set(accessToken, code.identity);
      sendJson(res, 200, { access_token: accessToken, token_type: "Bearer", expires_in: 300, id_token: idToken });
      return;
    }

    if (req.method === "GET" && url.pathname === "/userinfo") {
      const accessToken = (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
      const identity = accessTokens.get(accessToken);
      if (!identity) {
        sendJson(res, 401, { error: "invalid_token" });
        return;
      }
      sendJson(res, 200, { sub: identity.sub, email: identity.email, email_verified: true, name: identity.name });
      return;
    }

    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("not found");
  } catch {
    sendJson(res, 500, { error: "server_error" });
  }
});

server.listen(port, "127.0.0.1");

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
