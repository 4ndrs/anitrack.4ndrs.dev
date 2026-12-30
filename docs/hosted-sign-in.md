# Hosted browser sign-in

**Disabled.** Keep the static deployment unchanged. Deployment, AniList
registration and activation each need separate approval. The
[security review](https://github.com/4ndrs/anitrack.4ndrs.dev/pull/16)
and [provider review](https://github.com/4ndrs/anitrack.4ndrs.dev/issues/11)
track the outstanding decisions. Manual sign-in and direct sync remain available.

## Request flow

The five routes share the fixed base `https://anitrack.4ndrs.dev/api/signin/`.
They need no database, shared process, account lookup or redemption service.

1. AniTrack sends JSON `{id, key}` to `POST start`. Both values are 32 bytes
   encoded as unpadded base64url. The app keeps the temporary X25519 private
   key. It checks the returned Ed25519 `signingKey` against its build pin,
   displays `number` and opens `browser/begin#<ticket>`. The authenticated
   ticket binds the ID, public key and number for five minutes.
2. `GET browser/begin` sets a CSRF cookie and strips the fragment before
   showing the form. The page explains token handling before authorization.
   The same-origin POST checks the ticket and cookie-bound nonce. It sets
   a separate authenticated `__Host-anitrack` cookie with fresh state and
   the ticket fields. Both cookies use Secure, HttpOnly, SameSite=Lax,
   Path=/ and a five-minute maximum age. **Open AniList** uses the fixed
   authorization endpoint with state and an S256 challenge. The server
   derives the verifier using HMAC-SHA256 with the session key, a dedicated
   prefix and the random state. Only the token POST carries the verifier.
3. `GET callback` checks the cookie and state. Denial ends sign-in.
   On approval the function immediately exchanges the code at AniList
   over HTTPS with the registered redirect and client credentials. It
   allows eight seconds and 64 KiB of JSON, with no redirects or retries.
   The matched cookie is cleared on denial or exchange completion.
4. The function holds the token in memory to sign JSON containing `iss`
   (`https://anitrack.4ndrs.dev`), `aud` (`anitrack-desktop`), `id`, `key`,
   `exp` (Unix seconds) and `token`. A libsodium sealed box encrypts the
   signed bytes for the desktop key. The unpadded base64url reply lasts
   at most 60 seconds within the original deadline.
5. The page replaces the callback URL with `finish` before showing controls.
   After number comparison, **Open AniTrack** sends the encrypted reply via
   `dev.4ndrs.anitrack:/signin?reply=…`. **Copy sign-in response** offers
   the same reply for explicit paste. On timeout or cancellation the tab
   removes the reply and shows its final message without a network request.
   Reloading `finish` cannot recover the reply. Cancel in AniTrack too. Only the
   waiting app can enforce single acceptance. Cancellation cannot revoke
   an issued grant.

## Configuration for a future approved build

The [entry point](../signin/deployment.ts) has a source switch set to
`false`. A separately reviewed build must opt in. Even then the
[handler](../signin/hosted.ts) requires the exact HTTPS origin,
[Vercel system variables](https://vercel.com/docs/environment-variables/system-environment-variables)
`VERCEL_ENV` and `VERCEL_TARGET_ENV` both set to `production`, and all the
settings below. Never provide real settings to previews, tests or local builds.

| Production setting | Purpose |
| --- | --- |
| `ANITRACK_BROWSER_SIGNIN` | Only `enabled` allows starts and exchanges. |
| `ANILIST_CLIENT_ID` and `ANILIST_CLIENT_SECRET` | Dedicated code grant client registered for exactly `https://anitrack.4ndrs.dev/api/signin/callback`. |
| `ANITRACK_SESSION_KEY` | Random 32-byte key for tickets, cookies and verifier derivation. |
| `ANITRACK_SIGNING_SEED` | Independent random 32-byte Ed25519 seed. Pin its **public key only** as `ANITRACK_SIGNIN_PUBLIC_KEY` in the desktop build. |

Use canonical unpadded base64url for both keys and the public pin. Keep
the same keys across all function instances. Never place secrets in
`public/`, a repository, build output, logs, analytics or traces.

For a future [Vercel Node.js build](https://vercel.com/docs/functions/runtimes/node-js),
retain `public/` as the static output. Include `api/signin/`, the imported
`signin/` modules, `tsconfig.json`, `package.json` and the lockfile in the
build input. Exclude the loopback harness, tests and prototypes. Replace
the static-only empty install command with `npm ci --ignore-scripts`,
including build dependencies. Scope static headers to the static site.
A blanket `form-action 'none'` or `no-referrer` policy can break the form.
Verify the deployed API keeps its own nonce CSP, no-store, no CORS and
same-origin referrers on the form only. Use synthetic markers throughout.

## Before activation

- Demonstrate AniList rejects omitted or wrong verifiers, substituted
  codes and reused grants. A successful exchange cannot establish PKCE
  enforcement. Cookies and state cannot establish code ownership. Copied
  cookies can replay requests and concurrent exchanges can race.
- Confirm the exact redirect and denial behavior. Review access, retention
  and redaction for Vercel logs. Synthetic GETs exposed query fields
  including code and state. Cleaning the address bar cannot undo this.
  Update the [privacy notice](../public/privacy/index.html) for token
  handling, maintainer access, cookies, hosting logs, ciphertext in history,
  process arguments and clipboard tools, and how to revoke AniList access.
- Verify platform abuse limits across instances, headers and cookies in
  browsers, and macOS and Linux app delivery, fallback, cancellation,
  account review and offline edits. Offline WebKit tests use intercepted
  requests and the browser cookie jar. They cannot verify hosted routing,
  automatic cross-site cookie transmission or OS handlers.

## Rollback

Block the API at the platform and restore the static-only deployment.
Remove the enable setting and deploy a disabled build before reopening
routes. Verify starts and callbacks return 404. Stop new desktop attempts,
let outstanding replies expire and keep manual sign-in available.
Rotating the session key invalidates tickets and cookies. Coordinate
signing key changes with a desktop pin update. On exposure rotate affected
credentials, retire compromised pins and direct users to revoke access
on AniList.
