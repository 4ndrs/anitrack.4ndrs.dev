# Hosted browser sign-in

**Off by default.** Deployment, AniList registration and activation each
need separate approval. The
[security review](https://github.com/4ndrs/anitrack.4ndrs.dev/pull/16)
and [provider review](https://github.com/4ndrs/anitrack.4ndrs.dev/issues/11)
record the rollout decisions. Manual sign-in and direct sync remain available.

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

## Production configuration

The five [entry points](../api/signin/) load the same
[deployment module](../signin/deployment.ts). Without explicit opt-in
they return empty 404 responses. The [handler](../signin/hosted.ts)
requires the exact HTTPS origin,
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

## Build and verify the disabled site

Use a clean checkout of the reviewed commit. [package.json](../package.json)
pins the Vercel runtime to Node.js 24.x to match CI. Use at least 24.2
within that series for local checks. Run the
[offline tests](../README.md#check-changes) first. They exercise the upload
rules with Git, check the header patterns and call all five entry points
with synthetic settings. They cannot verify the host's routing.

[vercel.json](../vercel.json) uses the repository root, no framework and
`public/` for static output. The install runs
`npm ci --include=dev --ignore-scripts` so TypeScript can check the build
even in production. `npx --no-install tsc --noEmit` leaves the static files
untouched. The [Node.js functions](https://vercel.com/docs/functions/runtimes/node-js)
need both `libsodium-wrappers` and its locked dependency `libsodium`.

1. Check the [upload allowlist](../.vercelignore) whenever adding a file.
   The [Vercel CLI](https://vercel.com/docs/deployments/vercel-ignore)
   checks directory names without trailing slashes. Review the selected
   files before uploading. Expect only the listed static files, five API
   entries, four shared modules, package manifests, TypeScript config and
   Vercel config. Exclude local trials, tests, docs, prototypes, environment
   files and private assets. Use a clean copy of those inputs for local
   builds since the upload filter may not apply to a local build.
2. Before a separately approved deployment, record the current disabled
   deployment for rollback. Verify the project root and build settings
   against the checked-in config. Leave `ANITRACK_BROWSER_SIGNIN`
   unset. Never copy production secrets into local builds or previews.
   Inspect the build output for only the
   approved static assets and five functions with their runtime dependencies.
   Stop on any missing or unexpected files.
3. After deployment, check `/`, `/privacy`, the gallery and image links.
   Compare the four static headers with `vercel.json`. Check that requests
   for `/signin/trial.ts`, `/package.json` and an unknown API path return 404.
4. Send an empty POST to `start`, GET and POST to `browser/begin` and GET
   to `callback`, `finish` and `canceled` under `/api/signin/`. Expect empty
   404 responses with `Cache-Control: no-store`, `Referrer-Policy: no-referrer`,
   no cookies, no CORS grant and the handler's own restrictive CSP. Check
   that no static policy was added. Never use real authorization data.

## Before activation

- Use the [recorded provider decision](browser-sign-in.md#what-we-verified).
  Keep the S256 challenge and verifier on each exchange. Never retry a
  failed exchange or log provider payloads. Treat callback URLs as sensitive.
  Vercel logs can contain code and state even after the browser replaces
  the URL. Restrict log access, review retention and redaction, and verify
  the [privacy notice](../public/privacy/index.html) covers these limits.
- With synthetic data in a separately approved test, verify that the
  form retains its nonce CSP and same-origin referrer policy. Static
  `form-action 'none'` or `no-referrer` headers can break submission.
- Verify platform abuse limits across instances, headers and cookies in
  browsers, and macOS and Linux app delivery, fallback, cancellation,
  account review and offline edits. Offline WebKit tests use intercepted
  requests and the browser cookie jar. They cannot verify hosted routing,
  automatic cross-site cookie transmission or OS handlers.

## Activate after explicit approval

1. Verify the disabled deployment and save its rollback reference. Confirm
   the registered callback, the desktop public pin and the platform limits.
2. Set `ANITRACK_BROWSER_SIGNIN=enabled` for production only. Deploy the
   reviewed revision again. Changing an environment setting alone leaves
   existing deployments untouched.
3. On the canonical domain, start an attempt with a temporary desktop key
   and check that the returned signing key matches the desktop pin. Cancel
   before authorization unless a live test is approved. Verify previews and
   alternate domains still reject sign-in. Roll back on any mismatch.

## Rollback

If the disabled deployment fails verification, restore the recorded
disabled deployment and recheck the pages, headers and API 404s.

After activation, block the API at the platform and restore the verified
disabled deployment.
Remove the enable setting and deploy a disabled build before reopening
routes. Verify starts and callbacks return 404. Stop new desktop attempts,
let outstanding replies expire and keep manual sign-in available.
Rotating the session key invalidates tickets and cookies. Coordinate
signing key changes with a desktop pin update. On exposure rotate affected
credentials, retire compromised pins and direct users to revoke access
on AniList.
