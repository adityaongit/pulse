# OpenID Connect sign-in

Pulse can use a standards-compliant OpenID Connect (OIDC) provider for application sign-in. OIDC is separate from
Google Health authorization: each Pulse user still connects their own Google account from Settings to import health
data.

OIDC is disabled by default and requires `DATA_SOURCE=google`. It is not available on the shared demo account.

## Enable OIDC

Set the public Pulse URL in `APP_URL` when Pulse runs behind a reverse proxy. Register this callback with the provider:

```text
<APP_URL>/api/auth/callback/<OIDC_PROVIDER_ID>
```

With the default provider ID, the callback is `https://pulse.example.com/api/auth/callback/oidc`. The proxy must pass
that path through to Pulse. The issuer must be reachable from the Pulse server and serve its discovery document at
`<OIDC_ISSUER_URL>/.well-known/openid-configuration`.

Start with this provider-neutral configuration, then set the issuer and client credentials issued for your Pulse
installation:

```dotenv
APP_URL=https://pulse.example.com
OIDC_ENABLED=true
OIDC_PROVIDER_ID=oidc
OIDC_PROVIDER_NAME=OpenID Connect
OIDC_ISSUER_URL=https://id.example.com
OIDC_CLIENT_ID=<client-id>
OIDC_CLIENT_SECRET=<client-secret>
OIDC_SCOPES="openid profile email"
OIDC_AUTO_LOGIN=false
OIDC_ALLOW_PASSWORD_LOGIN=true
OIDC_AUTO_PROVISION=false
```

Restart Pulse after changing the environment. Keep the client secret in the server environment; do not expose it in a
browser or commit it to source control.

| Variable | Default | Description |
|---|---|---|
| `OIDC_ENABLED` | `false` | Enable OIDC sign-in. Requires `DATA_SOURCE=google`. |
| `OIDC_PROVIDER_ID` | `oidc` | Stable lowercase identifier used in the callback path. Use lowercase letters, numbers, `_` or `-`. |
| `OIDC_PROVIDER_NAME` | `OpenID Connect` | Name shown on sign-in and account settings. |
| `OIDC_ISSUER_URL` | unset | Exact issuer identifier from the discovery document, not the discovery URL or an endpoint URL. |
| `OIDC_CLIENT_ID` | unset | Client ID for this Pulse installation. |
| `OIDC_CLIENT_SECRET` | unset | Confidential-client secret. |
| `OIDC_SCOPES` | `openid profile email` | Space-separated scopes. Pulse always requests `openid`, `profile` and `email`. |
| `OIDC_AUTO_LOGIN` | `false` | Automatically start OIDC sign-in from the login page. The password fallback remains available when password login is enabled. |
| `OIDC_ALLOW_PASSWORD_LOGIN` | `true` | Allow Pulse password sign-in. Set to `false` only after testing OIDC access for every administrator. |
| `OIDC_AUTO_PROVISION` | `false` | Allow eligible, unknown OIDC identities to create Pulse accounts under the current registration policy. |

Google Health still needs its separate `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. These credentials serve Google
Health integration and are not the OIDC client credentials.

## Discovery and security

At startup Pulse checks the discovery document's issuer, Authorization Code support, token authentication method,
signing algorithms and endpoint URLs. The configured issuer must exactly match the document. HTTPS is required for
the issuer and discovered endpoints; loopback HTTP is allowed only for local development outside production. Pulse
uses PKCE and verifies the ID token's signature, issuer, audience, expiry and nonce. It requires a verified email.
When profile claims come from UserInfo, Pulse requires its `sub` to match the verified ID token's `sub`.

If discovery is invalid or unavailable, OIDC sign-in is disabled while password login remains available. When password
login is disabled, Pulse refuses to start if OIDC cannot be validated, so a temporary provider outage cannot silently
leave the server serving without a working sign-in method.

Use a confidential client dedicated to this Pulse instance. Keep the Pulse callback on HTTPS, restrict provider-side
client access as appropriate, and protect the database and backups because Better Auth stores linked account tokens
there. The client secret stays on the server. An ID token may be sent through the browser to the provider as a logout
hint; protect browser history, proxy access logs and provider logs accordingly. Pulse does not trust identity headers
from a reverse proxy.

## Linking accounts and registration

To link an existing account, sign in with its current method, open **Settings → Account**, and choose **Link OpenID
Connect**. Pulse binds the identity to the signed-in user using the configured issuer and the provider's stable `sub`.
An email match never links or merges accounts. The provider must return a verified email for sign-in and linking. A
linked identity keeps the existing Pulse user ID, profile, role, journal, health history and Google Health connection.

With `OIDC_AUTO_PROVISION=false`, a linked identity can sign in, but an unknown identity cannot create an account. A
new server can still create its first owner through the OIDC sign-up page when `ADMIN_EMAILS` contains that owner's
verified email. Otherwise, create an account through Pulse's existing password sign-up policy and link OIDC from
Settings.

With `OIDC_AUTO_PROVISION=true`, OIDC account creation follows Pulse's current registration mode:

- **Open:** a visitor may create an account.
- **Invite:** a current Pulse invitation is required. Start from the invitation's sign-up link so Pulse can carry the
  invitation through the OIDC flow.
- **Closed:** regular account creation is refused.
- **First owner:** the verified `ADMIN_EMAILS` address may create the first account while the database is empty. That
  address is reserved after the first account exists.

Pulse never links an account because the provider email matches an existing Pulse email. Unknown users must meet the
registration policy even when `OIDC_AUTO_LOGIN=true`.

## Automatic login and password access

`OIDC_AUTO_LOGIN=true` starts OIDC sign-in when a visitor opens the login page. When password login is enabled, the
page keeps a password sign-in option. Pulse logout suppresses automatic redirection in that browser for five minutes;
the user can still choose the OIDC button manually.

Before setting `OIDC_ALLOW_PASSWORD_LOGIN=false`, verify that every administrator has linked the configured OIDC
issuer and can sign in with it. On an empty database, set `ADMIN_EMAILS` so the first administrator can be created with
a verified OIDC email. Pulse then disables password sign-in on the server as well as hiding the password form. To
unlink the only OIDC identity, first enable password login or add another usable sign-in method.

### Account recovery

If OIDC is unavailable, restore the provider or issuer configuration. For password-backed accounts, set
`OIDC_ALLOW_PASSWORD_LOGIN=true` and restart Pulse to restore password sign-in.

If an administrator has no password credential, an owner with server access can temporarily enable password login,
then run Pulse's existing recovery script inside the app container:

```sh
docker compose exec pulse node scripts/reset-password.mjs admin@example.com
```

The script prints a temporary password and signs out that account's sessions. Sign in, repair or relink OIDC, change
the temporary password, and disable password login again if desired. Keep the printed password private.

## Logout

For an OIDC-created session, Pulse ends the local session and redirects the browser to the provider's discovered
`end_session_endpoint`, if available. The provider may ask for confirmation. Pulse sends `client_id`, a fixed
post-logout callback, a short-lived state, and a matching ID token hint when one is available. If discovery is
unavailable, the endpoint is absent or invalid, `APP_URL` is unset, or the session predates this feature, Pulse
performs local logout only. A provider outage after redirection can leave its browser session active; the Pulse
session has already ended. A password-created session always signs out locally. Logout does not revoke the user's
Google Health connection or stop its sync.

For centralized logout, register `<APP_URL>/oidc/backchannel-logout` with the provider. This server-to-server POST
does not require a browser cookie. Pulse checks the signed logout token using the discovery document's `jwks_uri`,
the configured issuer, client ID and advertised asymmetric signing algorithms. It requires the standard logout
event and `jti`, rejects `nonce`, and accepts tokens issued within five minutes, with one minute of clock skew.
Replay records are stored in the database, shared across instances, and expire after the acceptance window.

Pulse records the issuer, provider ID, subject and optional `sid` on new OIDC sessions. A subject-only token revokes
all matching OIDC sessions; a `sid`-only token revokes matching provider sessions; if both are present both must match.
Password sessions and sessions from other issuers or providers are unaffected. Previously created sessions have no
verified binding and cannot safely be identified for back-channel logout: ask users to sign out and back in after
upgrading, or revoke their existing sessions through the admin dashboard. Migration adds nullable session fields and
a replay table, preserving existing accounts and sessions. All instances must share the same database and be upgraded
before relying on centralized logout. Each authenticated request checks the session in the database.

### Pocket ID example

For a Pulse instance at `https://pulse.example.com`, configure a confidential Pocket ID client with the following
values. Replace the host with your public `APP_URL` and use the actual `OIDC_PROVIDER_ID` in the authentication path.

| Pocket ID configuration | Pulse endpoint |
|---|---|
| Callback URLs | `https://pulse.example.com/api/auth/callback/oidc` |
| Logout Callback URLs | `https://pulse.example.com/oidc/logout/callback` |
| Back-Channel Logout URL | `https://pulse.example.com/oidc/backchannel-logout` |

Set `OIDC_ISSUER_URL` to Pocket ID's exact public issuer, and use that client's ID and secret in Pulse. Pocket ID must
be able to reach the back-channel URL over the network; review its outbound host policy when Pulse is private. To
verify, sign in through Pocket ID on two browsers after upgrading, then revoke the app or end the applicable provider
session. Reload Pulse in each browser and verify that an authenticated API request is rejected. Check separately that
an unrelated account and a password-created session remain signed in. Use a test account and a non-production
provider when validating changes.

## Troubleshooting

| Symptom | Check |
|---|---|
| `redirect_uri_mismatch` | Register the exact callback, including `/api/auth/callback/<OIDC_PROVIDER_ID>` and HTTPS. |
| Provider unavailable | Check Pulse's startup log and confirm the Pulse server can reach the issuer's discovery document. |
| Issuer mismatch | `OIDC_ISSUER_URL` must exactly equal the discovery document's `issuer`, including any path or trailing slash. |
| Endpoint rejected | Use HTTPS endpoints. Loopback HTTP is only for local development outside production. |
| Email is not verified | Verify the address at the provider before signing in or linking the identity. |
| Existing account is not linked | Sign in with that account's existing method and link OIDC in Settings. Pulse will not merge accounts by email. |
| New identity is refused | Check `OIDC_AUTO_PROVISION` and the server's open, invite or closed registration mode. |
| OIDC-only startup is refused | Restore valid discovery and ensure every administrator linked the issuer; temporarily set `OIDC_ALLOW_PASSWORD_LOGIN=true` for recovery. |
| Provider logout is skipped | Check `APP_URL`, the discovered `end_session_endpoint`, and whether this session was created by OIDC after the migration. |
| Logout callback returns 400 | Register the exact logout callback, allow cookies, and start logout again; state expires after five minutes. |
| Centralized logout does not revoke a session | Check Pocket ID's back-channel URL and network policy, issuer and client ID, server clock, signing keys, and whether the session was created before the migration or through a password. |
