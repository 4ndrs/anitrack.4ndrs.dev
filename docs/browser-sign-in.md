# Browser sign-in for AniTrack

Draft contract for [website #6][review] · 30 December 2026

**For discussion.** This review authorizes no live requests, registration,
deployment or change to the released app.

## What the user sees

1. In Account, choose **Sign in with AniList**. Keep AniTrack open. It shows
   a short matching number and opens the system browser.
2. Approve access on AniList. On the return page, check the number against
   the open app. Only continue if you started the request on this computer.
3. Choose **Open AniTrack**. The browser may ask permission. If the link
   fails, choose **Use a code instead** and enter the one-time code in the
   waiting app. The matching number and fallback code have different jobs.
4. AniTrack shows the verified username. Confirm the account before saving.
   A returning profile opens offline. A new profile starts empty until
   **Sync list**. Keep manual sign-in available throughout.

## What needs registering

The maintainer registers one AniList application with the exact HTTPS return
address `https://anitrack.4ndrs.dev/api/signin/callback`. Its secret stays
in the production function. People installing AniTrack need no developer
account. A small TypeScript function handles sign-in. A short-lived shared
store coordinates separate requests. Sync and edits still go directly from
the desktop to AniList.

The installed app also declares a URL scheme so a browser can bring it forward.
Use the existing [bundle identifier][packaging] and a single literal link,
`dev.4ndrs.anitrack:/signin`. It carries **no parameters or credentials**.

- On macOS, declare `CFBundleURLTypes` in the bundle before signing. Route
  [AppKit URL events][mac] to the existing Slint event loop, including when
  the app is already running. Check the packaged build with Homebrew.
- On Linux, add [`x-scheme-handler/dev.4ndrs.anitrack`][mime] to the
  [desktop entry][desktop] and accept one URL through [`%u`][exec]. Forward
  only a wake-up signal to the waiting process through user-private IPC.
  Reject other users. Avoid a second library window. Verify Gentoo and
  [desktop-integrated and standalone AppImages][appimage]. Leave the
  user's default handler alone.

Treat every URL as untrusted. Reject any other spelling, host, query,
fragment or extra argument. A competing handler can intercept the wake-up
or another page can trigger it. Neither grants access. Ignore it with no
pending sign-in. A cold start cannot resume a secret lost on quit.
See [RFC 8252 §§7–8][native] on system browsers and scheme interception.

## Provider evidence and open questions

[AniList's guide][auth] documents broad access, one-year tokens, no scopes
and no refresh tokens. Its [code grant][grant] requires an exact redirect,
returns a code in the query and uses a server secret at the token endpoint.
The [implicit flow][implicit] puts the access token in a fragment, so I would
keep it out of the new callback.

The [published instructions][source] do not establish whether AniList echoes
`state` on approval and denial, enforces S256 PKCE, rejects mismatched or
missing verifiers, or how long a code remains valid. No live behavior was
tested. Confirm those points, single use and redirect matching through
provider documentation or a separately approved isolated test. A successful
exchange alone cannot establish enforcement. Require state and S256 for
this design. Stop and revisit it if either is unavailable. Follow
[RFC 9700 §§2.1, 4.5–4.8][bcp] and [RFC 7636][pkce].

## Proposed handoff

The proposed endpoints share the fixed production origin and `/api/signin/`
prefix. Use HTTPS, exact methods and bounded input. All random values come
from an OS-backed secure generator. Each proof has a separate purpose.

1. **Start.** Rust generates a fresh 32-byte verifier held only in memory.
   `POST start` takes its S256 challenge. The server creates a random
   32-byte transaction ID, a six-digit comparison number and a five-minute
   deadline. Return the ID, number and deadline. Rust builds the browser
   URL from the fixed origin and public ID. Never accept a destination URL.
2. **Bind the browser.** `GET begin` with that ID serves a same-origin
   confirmation form. Bind the first valid POST to a fresh random
   `__Host-anitrack` cookie (Secure, HttpOnly, SameSite=Lax, Path=/). Require the
   expected Origin and a CSRF nonce on browser forms. Create a separate
   one-use random state and server-side PKCE verifier per attempt.
   Use the server verifier for AniList and the desktop verifier only for
   the handoff. Supersede any earlier attempt bound to the same cookie.
   Redirect only to AniList's fixed authorize endpoint with the registered
   redirect, client ID, response type code, state and server S256 challenge.
3. **Return.** On `GET callback` require exactly one matching state,
   the bound cookie, a live attempt and either one code or a denial.
   Reject ambiguous inputs. Consume state atomically. End a bound denial.
   Keep the authorization code encrypted for at most 60 seconds, bounded
   by the initial deadline and provider lifetime. Immediately redirect
   with 303 to a clean same-origin page. Show the comparison number and
   time left there. A mismatched number means cancel. Explain that approving
   someone else's link could give them access. This check depends on the
   user comparing both screens, a [known phishing risk][phishing].
4. **Return to the app.** The **Open AniTrack** button confirms the match
   via a same-origin POST. On success, try the fixed app link and offer a
   retry button if the browser blocks it. On wake, the waiting app sends
   its ID and verifier to `POST redeem`. No background polling is required.
   A bound browser POST can instead move an unclaimed, confirmed attempt
   to manual mode atomically, disabling automatic redemption. Display
   eight random base32 characters once. In manual mode also require that
   code in the redemption body. Keep only a keyed digest and allow five
   guesses per attempt.
   Never send the comparison number as proof.
5. **Redeem once.** Check mode, deadline and desktop proof before an
   atomic claim. Only the winner can exchange the stored authorization
   code with AniList via POST using the server PKCE verifier, fixed
   redirect, client credentials and authorization code grant. Disable
   redirects. Return the token only in that desktop HTTPS response.
   Never save it on the server. Consume the attempt even on timeout,
   exchange failure or lost response. Start fresh on uncertainty.
6. **Verify locally.** Query AniList [Viewer][viewer] directly. Require a
   positive ID and nonempty name. Split verification from saving so a
   canceled or stale result can never commit. Reconnect requires the
   original profile ID. For Add account, show the verified identity before
   replacing a login or selecting a profile. Persist only via the OS
   credential store and existing profile transaction. Never sync on login.

## Failure boundaries and retention

- Keep one active attempt per app. Invalidate it on cancel, timeout, quit,
  new attempt or profile change. Send a best-effort `POST cancel` with
  desktop proof, discard the verifier and ignore late responses. A bound
  browser can also cancel. Use atomic transitions across instances.
  Tag each request locally so old results cannot complete a new login.
  If the store fails, stop.
- Use an expiring store with persistence and backups disabled. Store only
  the transaction fields above, hashed session identifiers, mode, deadlines
  and attempt counters. Protect the provider verifier and code with managed
  encryption. Delete on completion, cancellation or expiry. Clear the cookie.
  Start with five starts per minute per source and one redemption attempt
  per second per session. Use short-lived counters and return 429 with
  retry guidance. Do not retain a history of devices or accounts.
- Serve no third-party content on sign-in pages. Set no-store, no-referrer,
  a restrictive CSP and frame denial. Exclude these routes from analytics,
  traces, caches, payload capture and error reports. Reject browser-origin
  requests to desktop-only routes and disable CORS. Return fixed errors.
  Never echo provider responses.
- **Hosting check.** The provider's callback query can appear in history
  and [Vercel request logs][logs]. A 303 cannot scrub earlier copies.
  Prove with synthetic markers that query values, cookies, headers and
  bodies are excluded from platform logs, drains and diagnostics. Verify
  actual metadata retention. If unavailable, keep the callback disabled
  and reconsider hosting. Keep production credentials out of previews.
- Only a rejected saved credential should prompt reauthorization. On network
  errors, throttling or credential-store failure, keep the existing
  profile, login and unsent edits. Discard any uncommitted candidate.

## Checks before rollout

- Test a fake provider and isolated credentials first. Cover approval,
  denial, missing and duplicate fields, mismatched state, cookie or
  verifier, injected codes, expired grants, replay and simultaneous
  redemption. Race cancellation, fallback and switching profiles against
  late replies. Simulate store outages, 429s and lost exchange responses.
- On macOS and Linux, try an existing and a new profile, two windows,
  blocked links, a different handler, fallback, cold start and revoked
  access. Verify offline edits stay with their owner. Inspect logs and
  browser navigation using harmless markers only.
- Agree on this contract before [callback work][callback] and
  [desktop implementation][app]. Resolve [provider questions][terms] and
  revise the [privacy notice][privacy] before activation. It currently
  says the website never handles tokens. Disclose transient processing,
  the session cookie, host, store and actual retention. Require separate
  approval for live testing, deployment and activation.
- To roll back, turn off new attempts and exchanges, invalidate outstanding
  sessions and retain manual login. Existing saved profiles keep syncing
  directly. If credentials are exposed, disable the integration, rotate
  the app secret and direct affected users to revoke access on AniList.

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
[implicit]: https://docs.anilist.co/guide/auth/implicit
[source]: https://github.com/AniList/docs/blob/9054fce63f901c0aa2747454a51497ab74244e6e/docs/guide/auth/authorization-code.md
[bcp]: https://www.rfc-editor.org/rfc/rfc9700.html
[native]: https://www.rfc-editor.org/rfc/rfc8252.html
[pkce]: https://www.rfc-editor.org/rfc/rfc7636.html
[phishing]: https://www.rfc-editor.org/rfc/rfc8628.html#section-5.4
[logs]: https://vercel.com/docs/logs/runtime
