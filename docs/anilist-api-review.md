# AniList API review for shared sign-in

Review for [#11](https://github.com/4ndrs/anitrack.4ndrs.dev/issues/11) · 30 December 2026

**Keep shared sign-in off.** I recommend keeping direct desktop sync and
[manual connection][manual] while resolving the questions below. The owner still
needs to decide whether to enable shared sign-in.

## What makes AniTrack a client

[AniList's API terms][terms] prohibit competing, non-complementary trackers
using either user or media data. They also prohibit bulk collection, hoarding
and using the API for storage or backups.

AniList manages the account and authoritative list. The [desktop client][sync]
refreshes on request, saves edits locally and tries to send them immediately.
It [checks the viewer][viewer] before [retrying that account's edits][refresh].
AniList confirms [additions][add] and [deletions][delete]. The [website][privacy]
hosts no libraries. This supports a complementary role. Keep independent
tracking accounts, catalog mirrors and hosted backups out of scope.

The [offline copy][local] includes notes, metadata and covers per profile.
Disconnect leaves it readable. A private database backup is a local file operation.
The [terms] specify no cache lifetime or explicit
offline exception. Keep downloads tied to the user's list and searches.
Preserve removal controls and warn before discarding unsent edits.

## Recommendations

- **Name and credit.** Keep `AniTrack` for the app and OAuth registration.
  The [naming rules][terms] forbid AniList or AniChart alone. Names using
  either must end in `UNOFFICIAL`, `for AniList` or `for AniChart` as applicable.
  Change the [page title][page] from “AniTrack — AniList for macOS and Linux”
  to “AniTrack for AniList”. Keep the independent-project footer. I recommend
  linking “[Anime data from AniList](https://anilist.co/)” in the gallery and desktop README.
  The terms prescribe no general credit line.
- **Screenshots.** All four [gallery images][gallery] match the [desktop originals][originals]
  and show covers. Details and Find anime also show synopses. AniList documents
  [cover URLs][covers]. Its [website use license][license] restricts public
  display and mirroring of website materials. Its reach over API content is
  unclear. Verify permission for those images and text separately from the
  [software license][gpl]. If permission is unclear, check with the rights holders
  before reusing those images in new materials.
- **Request pacing.** [AniList][limits] lists 90 requests per minute, a temporary
  limit of 30 and burst controls. [Sync][pacing] uses response headers and
  bounded retries, but a [new search][search] starts with a fresh timer.
  Share the cooldown across desktop GraphQL operations. Test that a simulated
  429 blocks the next operation through `Retry-After` and `X-RateLimit-Reset`.

## Before rollout

[Public search][search] works signed out. [AniList requires OAuth][auth] for
private data and writes. Tokens grant broad access without scopes or refresh
tokens. Explain this before connection and reauthorize after one year or on
revocation. Keep tokens in the OS credential store. The guide describes app
registration and does not specify a separate review process for this use.

**Get owner approval before any outreach.** Ask AniList whether this offline
client qualifies as complementary, what retention is acceptable after disconnect
or revocation, what rights and credits apply to cached art and public screenshots,
and whether a shared desktop registration requires review. Recheck the
[commercial terms][terms] before monetizing. Noncommercial use is free.
Monthly revenue below $150 is free and above $150 requires a license.
Clarify the exact threshold if relevant.

Record answers or remove uncertain uses before reconsidering. Follow the
[roadmap] through security review, callback and desktop integration. Update the
[privacy notice][privacy] for verified release behavior, including per-profile
removal, the shared app name for revocation, what the browser and host receive,
logs and retention. The [proposed code exchange][design] would put a token in server memory
briefly. The current notice says tokens never pass through the site. Correct
that claim before activating the exchange.
Require explicit owner approval before enabling live sign-in.

[terms]: https://docs.anilist.co/guide/terms-of-use
[auth]: https://docs.anilist.co/guide/auth/
[design]: https://github.com/4ndrs/anitrack.4ndrs.dev/issues/6
[limits]: https://docs.anilist.co/guide/rate-limiting
[covers]: https://docs.anilist.co/reference/object/mediacoverimage
[license]: https://www.iubenda.com/privacy-policy/909656
[roadmap]: https://github.com/4ndrs/anitrack.4ndrs.dev/issues/1
[page]: ../public/index.html
[privacy]: ../public/privacy/index.html
[gallery]: ../public/media/
[originals]: https://github.com/4ndrs/anitrack/tree/b240d32053909877f775f53f2f510505cdf1514c/docs/previews
[manual]: https://github.com/4ndrs/anitrack/blob/cb25001daf2c816d620e9dee6a0d2d1e84a58186/README.md#connect-to-anilist
[sync]: https://github.com/4ndrs/anitrack/blob/cb25001daf2c816d620e9dee6a0d2d1e84a58186/README.md#sync-and-offline-edits
[viewer]: https://github.com/4ndrs/anitrack/blob/cb25001daf2c816d620e9dee6a0d2d1e84a58186/src/sync.rs#L860-L882
[refresh]: https://github.com/4ndrs/anitrack/blob/cb25001daf2c816d620e9dee6a0d2d1e84a58186/src/sync.rs#L669-L755
[add]: https://github.com/4ndrs/anitrack/blob/cb25001daf2c816d620e9dee6a0d2d1e84a58186/README.md#find-and-add-anime
[delete]: https://github.com/4ndrs/anitrack/blob/cb25001daf2c816d620e9dee6a0d2d1e84a58186/README.md#delete-an-entry
[local]: https://github.com/4ndrs/anitrack/blob/cb25001daf2c816d620e9dee6a0d2d1e84a58186/README.md#personal-data-and-backups
[gpl]: https://github.com/4ndrs/anitrack/blob/cb25001daf2c816d620e9dee6a0d2d1e84a58186/README.md#license
[pacing]: https://github.com/4ndrs/anitrack/blob/cb25001daf2c816d620e9dee6a0d2d1e84a58186/src/sync.rs#L299-L384
[search]: https://github.com/4ndrs/anitrack/blob/cb25001daf2c816d620e9dee6a0d2d1e84a58186/src/sync.rs#L390-L441
