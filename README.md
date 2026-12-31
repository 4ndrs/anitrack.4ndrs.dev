# AniTrack website

This is the project page for [AniTrack](https://github.com/4ndrs/anitrack),
a personal AniList client for macOS and Linux built with Rust and Slint.
For downloads and setup, see the [desktop installation guide](https://github.com/4ndrs/anitrack#install-and-update).

## View locally

Open [public/index.html](public/index.html) in a browser. The static site
in `public/` needs no build step. The screenshots open as ordinary image
links if JavaScript is unavailable. The [browser sign-in functions](#hosted-browser-sign-in)
are separate and disabled by default.

The icon and screenshots are from the
[AniTrack desktop repository](https://github.com/4ndrs/anitrack/tree/b240d32053909877f775f53f2f510505cdf1514c)
under `packaging/icons` and `docs/previews`. See the
[desktop license and notices](https://github.com/4ndrs/anitrack#license).

The [privacy notice](public/privacy/index.html) covers the released desktop app
and the static site. Review it when changing sign-in, storage, hosting or
tracking. Verify the public `/privacy` route after deployment before linking
to it from a desktop release.

## Check changes

The tests use Node.js 24 (24.2 or later in that series) and Playwright's
WebKit browser. From the repository root, run

```sh
npm ci --ignore-scripts
npx playwright install webkit
npm test
```

On Linux, use `npx playwright install --with-deps webkit` to install missing
system libraries. The tests open the local page offline and exercise the
installation links, gallery controls, dialog focus and responsive layout.
`npm test` also checks the TypeScript and exercises sign-in against synthetic
providers, including an offline WebKit flow that intercepts all requests.
Check external destinations against the desktop README when changing links.

## Project status

The [roadmap](https://github.com/4ndrs/anitrack.4ndrs.dev/issues/1) tracks the
[Gallery design](https://github.com/4ndrs/anitrack.4ndrs.dev/issues/3),
[deployment](https://github.com/4ndrs/anitrack.4ndrs.dev/issues/5) and
[sign-in security review](https://github.com/4ndrs/anitrack.4ndrs.dev/issues/6).
No AniList account, credentials or Vercel project are needed to contribute.

See [working on the site](AGENTS.md) for review steps.

## Try browser sign-in locally

Use the [desktop trial](https://github.com/4ndrs/anitrack/issues/64) and
Node.js 24.2 or later in the 24.x series. From this checkout run

```sh
npm ci --ignore-scripts
node signin/trial.ts
```

The server prints its loopback port. Give that port to the trial app and
leave the server running. Press Ctrl+C when finished. Both sample accounts
are fictional. The trial never contacts AniList or needs credentials.

1. Start sign-in in AniTrack. In the browser, choose **Continue** and
   approve a sample account.
2. Compare the six digits with AniTrack on this computer. Cancel if they
   differ or you didn’t start the request. Otherwise, check **The numbers match**.
3. Choose **Open AniTrack**. If it doesn’t open, choose **Copy sign-in
   response** and paste into the waiting app. If the browser blocks copying,
   copy the selected text yourself. Check the sample name in AniTrack.

### How the trial works

The app creates a temporary key pair and sends its public key and a random
attempt ID. A five-minute authenticated ticket carries those fields and the
comparison number in the opening link’s fragment. The page removes the
fragment before showing the form. Continuing sets an HTTP-only cookie that
binds the ticket fields to a fresh state value.

The callback checks the cookie and state, immediately exchanges the sample
code and signs the result with Ed25519. A libsodium sealed box encrypts
the signed response to the app’s X25519 public key. The app link and paste
carry the same response, valid for up to one minute within the original
deadline. The browser replaces the callback URL before showing either
option. Opening the link or copying may leave encrypted data in system
history or clipboard tools.

There is no database or redemption endpoint. The callback keeps only
process-local keys. The simulated provider holds temporary grants and
token hashes in memory. It checks which attempt issued each code and
accepts a sample token once for a profile lookup. Only the desktop can
enforce single acceptance of a response. Closing the page cannot revoke
a response already sent.

This demo runs outside `public/` on HTTP loopback. It trusts a fresh
signing key supplied by the sample server at startup. It uses the
`dev.4ndrs.anitrack.sealedtrial` scheme and `anitrack-trial` issuer.

## Hosted browser sign-in

The five [Vercel functions](api/signin/) return 404 by default. Only a
production deployment with explicit opt-in and complete credentials can
serve sign-in requests. The desktop build must also trust the matching
public key. Users can still enter their own client ID and token.

Deployment and activation require separate approval. See the
[configuration, data flow and rollback plan](docs/hosted-sign-in.md)
and [sign-in design](docs/browser-sign-in.md).
