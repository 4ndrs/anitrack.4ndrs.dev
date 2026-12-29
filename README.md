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
