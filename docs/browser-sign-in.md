# Browser sign-in for AniTrack

Design decision for [website #6][review] · 30 December 2026

Start sign-in in AniTrack and approve access in your browser. Compare the
six-digit number on the website with the one in AniTrack, then choose
**Open AniTrack** to send the encrypted reply automatically. If that fails,
copy the same reply and paste it into AniTrack. Check the AniList username
in the app before saving. Manual token entry remains available.

Only the waiting AniTrack instance can open the reply. Vercel handles the
browser callback without a database. AniTrack needs no HTTP listener.
**Browser sign-in is off by default.** Deployment and activation require separate approval.

## What we verified

- A local-only isolated Mac check received the expected AniList `state`
  on both denial and approval. The approved code exchanged successfully
  with a verifier, and AniTrack queried [Viewer][viewer] directly. The
  trial did not save the login or sync the library. AniList may retain
  the grant. An isolated desktop test also completed the hosted redirect,
  restored the saved login after restart and synced the library read-only.
  [AniList's guide][auth] describes broad, year-long access without scopes
  or refresh tokens. Its [code grant][grant] and [published source][source]
  describe a code in the redirect query and a client secret for exchange.
- **[Decision for rollout](https://github.com/4ndrs/anitrack.4ndrs.dev/issues/22).**
  Use AniList’s authorization code flow and keep sending an S256 challenge
  and verifier. We accept the remaining risk without assuming AniList
  enforces [PKCE][pkce], a particular code lifetime or single use.
  The cookie and state match the browser to the attempt. They cannot prove
  which attempt received the code. Immediate exchange reduces the time an
  unused code is exposed. A leaked code could still be substituted before
  exchange. The [offline tests](../tests/hosted.test.mjs) model both kinds
  of provider. See [OAuth Security BCP §2.1.1][bcp].
- **Hosting exposure.** A synthetic preview GET exposed `code` and
  `state` in Vercel runtime logs. The synthetic POST body was absent from
  the logs inspected. Retention and pre-storage redaction remain unverified.
  Cleaning the URL affects the browser after the request reaches Vercel.
  [Vercel runtime logs][logs]

## Website and desktop contract

The [website function][callback] uses only
`https://anitrack.4ndrs.dev/api/signin/`. Register exactly
`https://anitrack.4ndrs.dev/api/signin/callback` for AniList. Keep provider
credentials, the session authentication key and the separate reply signing
key in production Vercel configuration. Keep previews on synthetic data.

1. **Start.** The [desktop app][app] creates a random attempt ID and a
   temporary encryption key pair. It keeps the private key in memory and
   sends the ID and public key to `POST start`. The server returns an
   authenticated ticket binding those fields to a six-digit number and
   five-minute deadline. AniTrack shows the number and opens
   `GET browser/begin` with the ticket in the URL fragment.
2. **Authorize.** The page removes the fragment before enabling its form.
   `POST browser/begin` checks the ticket, exact origin and cookie-bound
   CSRF nonce. It issues a short-lived authenticated `__Host-anitrack`
   cookie binding the attempt to fresh random state. Hosted cookies use
   Secure, HttpOnly, SameSite=Lax and Path=/. Send the user to AniList's
   fixed endpoint with the registered redirect, state and S256 challenge.
   The server derives the verifier from authenticated state using the
   session key and a dedicated purpose.
3. **Exchange.** `GET callback` requires a live cookie, exactly one
   matching state and either a single code or explicit denial. Reject
   duplicates, conflicts and malformed fields. Clear the matching session
   cookie on denial or exchange completion. Exchange promptly using the
   fixed AniList token endpoint, the registered redirect, client credentials
   and verifier. Bound the request time and response size. Disable retries
   and redirects. Keep the plaintext token only in function memory while
   constructing the reply.
4. **Return the reply.** The function signs the JSON claims with Ed25519
   and seals the signed bytes to the attempt public key using libsodium's
   sealed box. The claims carry `iss` (`https://anitrack.4ndrs.dev`),
   `aud` (`anitrack-desktop`), `id`, `key` (recipient public key),
   `exp` (Unix seconds) and `token`. Use unpadded base64url and bound the
   encoded reply to 32,768 characters. It expires at most 60 seconds after
   exchange, within the five-minute attempt. Serve the HTML directly and
   replace the callback URL before showing the comparison controls. If the
   page fails or is reloaded, start again.
5. **Compare and deliver.** Only enable delivery after the user confirms
   that the numbers match. Explain that approving a link started by someone
   else can give them access. **Open AniTrack** uses
   `dev.4ndrs.anitrack:/signin?reply=…`. **Copy sign-in response** copies
   the same ciphertext for explicit paste. Never copy or read the clipboard
   in the background. [Comparison and phishing guidance][phishing]
6. **Accept locally.** Both inputs go through the same bounded parser and
   signature and claim checks after decryption. Pin the hosted Ed25519
   public key in the build with `ANITRACK_SIGNIN_PUBLIC_KEY` and require
   any key advertised by `start` to match it. Check the issuer, audience,
   attempt ID, recipient key and deadline. Accept once and discard the
   private key. Ignore duplicate and late deliveries. Cancel, quit, expiry,
   a new attempt or profile change invalidates pending work.
7. **Verify and save.** Query AniList directly for a positive account ID
   and nonempty username. Reconnect only to the same ID. Show the username
   and ask before saving. Recheck the attempt and profile before committing
   through the existing profile and OS credential store flow. Preserve
   saved credentials and offline edits on failure. Sync remains manual.

Clearing the cookie cannot stop concurrent callbacks or replay of a copied
cookie. Single acceptance is local to AniTrack. Canceling locally
invalidates delivery and cannot revoke a grant already issued by AniList.

## Before rollout

- Resolve the [provider review][terms], check the registered redirect
  and obtain separate approval for deployment
  and activation. Test denial, malformed and oversized inputs, wrong
  cookies and origins, expiry, concurrent callbacks, replay, key mismatch,
  account mismatch, cancellation, back navigation and provider failures
  with a fake provider before requesting live checks.
- Use `Cache-Control: no-store`, no third-party content and a restrictive
  CSP with fresh nonces, `default-src 'none'`, `frame-ancestors 'none'`
  and `base-uri 'none'`. On callback pages including errors use
  `Referrer-Policy: no-referrer` and `form-action 'none'`. On query-free
  form pages use `same-origin` and `form-action 'self'` to preserve the
  [Origin header][origin]. Reject missing, null and foreign origins on form
  POSTs and disable CORS.
- Verify [macOS URL registration][packaging] before signing and delivery
  via [AppKit events][mac]. On Linux register the [scheme][mime] in the
  [desktop entry][desktop] with [`%u`][exec], validate the argument and
  forward only the bounded reply over user-private IPC. Leave existing
  default handlers alone. Check macOS and Linux packages, including
  Homebrew, Gentoo and [AppImage][appimage]. Exercise missing or [competing
  handlers][native], cold starts, truncated links, long replies, paste and
  delivery races. The app should ignore replies without a waiting attempt.
- Confirm platform rate limits and request size limits before activation.
  Cover public start and browser routes and callback bursts. Exercise
  throttling and timeouts with synthetic traffic and preserve manual sign-in
  and offline edits on failure. In-memory function counters cannot enforce
  shared limits across Vercel instances.
- Use fixed errors and exclude sign-in data from app logs, analytics,
  traces and error reports. Restrict Vercel log access and retention.
  Inspect logs, history, referrers, caches, process arguments and clipboard
  behavior with synthetic markers. Update the [privacy notice][privacy]
  before activation. Before sending the user to AniList, explain that the
  website briefly handles the token after approval. Document maintainer
  access, cookies, Vercel query logs, retention uncertainty, ciphertext
  copies and revocation.
- Rehearse disabling starts and exchanges, stopping new desktop attempts
  and letting outstanding replies expire. Keep manual token entry and
  direct sync available. Rotating the session key invalidates in-flight
  tickets and cookies. With a single desktop pin, coordinate signing key
  changes with a desktop update or a separately reviewed overlap plan.
  Keep sign-in disabled if the served signer and desktop pin disagree.
  On exposure, rotate affected secrets, retire compromised desktop pins
  and direct affected users to revoke access on AniList.

[review]: https://github.com/4ndrs/anitrack.4ndrs.dev/issues/6
[terms]: https://github.com/4ndrs/anitrack.4ndrs.dev/issues/11
[callback]: https://github.com/4ndrs/anitrack.4ndrs.dev/issues/7
[app]: https://github.com/4ndrs/anitrack/issues/64
[privacy]: ../public/privacy/index.html
[packaging]: https://github.com/4ndrs/anitrack/blob/cb25001daf2c816d620e9dee6a0d2d1e84a58186/scripts/package-macos.sh#L27-L39
[desktop]: https://github.com/4ndrs/anitrack/blob/cb25001daf2c816d620e9dee6a0d2d1e84a58186/packaging/linux/anitrack.desktop
[viewer]: https://github.com/4ndrs/anitrack/blob/cb25001daf2c816d620e9dee6a0d2d1e84a58186/src/sync.rs#L226-L294
[mac]: https://developer.apple.com/documentation/appkit/nsapplicationdelegate/application%28_%3Aopen%3A%29
[mime]: https://specifications.freedesktop.org/shared-mime-info/latest/ar01s02.html
[exec]: https://specifications.freedesktop.org/desktop-entry/latest-single/
[appimage]: https://docs.appimage.org/user-guide/run-appimages.html
[auth]: https://docs.anilist.co/guide/auth/
[grant]: https://docs.anilist.co/guide/auth/authorization-code
[source]: https://github.com/AniList/docs/blob/9054fce63f901c0aa2747454a51497ab74244e6e/docs/guide/auth/authorization-code.md
[bcp]: https://www.rfc-editor.org/rfc/rfc9700.html#section-2.1.1
[native]: https://www.rfc-editor.org/rfc/rfc8252.html
[pkce]: https://www.rfc-editor.org/rfc/rfc7636.html
[phishing]: https://www.rfc-editor.org/rfc/rfc8628.html#section-5.4
[logs]: https://vercel.com/docs/logs/runtime
[origin]: https://fetch.spec.whatwg.org/#append-a-request-origin-header
