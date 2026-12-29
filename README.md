# AniTrack website

This is the project page for [AniTrack](https://github.com/4ndrs/anitrack),
a personal AniList client for macOS and Linux built with Rust and Slint.
For downloads and setup, see the [desktop installation guide](https://github.com/4ndrs/anitrack#install-and-update).

## View locally

Open [public/index.html](public/index.html) in a browser. The contents of
`public/` are the entire site. There is no build step. The screenshots
open as ordinary image links if JavaScript is unavailable.

The icon and screenshots are from the
[AniTrack desktop repository](https://github.com/4ndrs/anitrack/tree/b240d32053909877f775f53f2f510505cdf1514c)
under `packaging/icons` and `docs/previews`. See the
[desktop license and notices](https://github.com/4ndrs/anitrack#license).

The [privacy notice](public/privacy/index.html) covers the released desktop app
and the static site. Review it when changing sign-in, storage, hosting or
tracking. Verify the public `/privacy` route after deployment before linking
to it from a desktop release.

## Check changes

The tests use Node.js 24 and Playwright's WebKit browser. From the repository
root, run

```sh
npm ci --ignore-scripts
npx playwright install webkit
npm test
```

On Linux, use `npx playwright install --with-deps webkit` to install missing
system libraries. The tests open the local page offline and exercise the
installation links, gallery controls, dialog focus and responsive layout.
Check external destinations against the desktop README when changing links.

## Project status

The [roadmap](https://github.com/4ndrs/anitrack.4ndrs.dev/issues/1) tracks the
[Gallery design](https://github.com/4ndrs/anitrack.4ndrs.dev/issues/3),
[deployment](https://github.com/4ndrs/anitrack.4ndrs.dev/issues/5) and
[sign-in security review](https://github.com/4ndrs/anitrack.4ndrs.dev/issues/6).
No AniList account, credentials or Vercel project are needed to contribute.

See [working on the site](AGENTS.md) for review steps.

## Try browser sign-in locally

With Node.js 24.2 or newer, run `node signin/trial.ts` from this checkout.
It prints the port to use with the [desktop trial](https://github.com/4ndrs/anitrack/issues/64).
Keep it running until you close the trial app, then press Ctrl+C. Use only
the two sample accounts. No AniList application, password or token is needed.

The server listens on the IPv4 loopback interface. The desktop keeps a random
verifier in memory. The browser binds the attempt when you select Continue.
After sample approval, compare the number with the app. The return link only
wakes the waiting app. Choosing a one-time code disables automatic redemption.
The app must prove it started the attempt either way. It checks the sample
profile before asking you to confirm.

An attempt lasts up to five minutes, with at most one minute after approval.
The server keeps temporary state in one process. It drops a claim before
exchanging it, even if the exchange fails. Stopping the server discards all
outstanding attempts. The sample provider accepts each synthetic access token
once to return a fictional identity.

This code runs outside `public/` and has no Vercel route. Keep the existing
manual desktop login for real accounts. Before a live trial, review provider
support, the privacy notice and hosting logs. A hosted implementation needs
HTTPS, server-only configuration, protected short-lived shared storage with
atomic claims, and explicit deployment approval. See the [security review](https://github.com/4ndrs/anitrack.4ndrs.dev/pull/16).
