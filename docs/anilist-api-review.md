# AniList API review for shared sign-in

Review for [#11](https://github.com/4ndrs/anitrack.4ndrs.dev/issues/11) · 31 December 2026

**Proceed with the authorization code flow.** The [rollout decision][decision]
keeps the existing safeguards and accepts the uncertainty about provider
code binding. We can implement the feature without provider outreach.
Deployment and activation still require separate approval. Keep direct
desktop sync and [manual connection][manual] available.

## What makes AniTrack a client

[AniList's API terms][terms] prohibit competing, non-complementary trackers
using either user or media data. They also prohibit bulk collection, hoarding
and using the API for storage or backups.

AniList manages the account and authoritative list. The [desktop client][sync]
refreshes on request, saves edits locally and tries to send them immediately.
It [checks the viewer][viewer] when connecting and [retries edits for the
same account][refresh] during sync.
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

## Account access and open questions

[Public search][search] works signed out. [AniList requires OAuth][auth] for
private data and writes. Tokens grant broad access without scopes or refresh
tokens. Explain this before connection and reauthorize after one year or on
revocation. Keep tokens in the OS credential store. The guide describes app
registration and does not specify a separate review process for this use.

The published terms leave questions about offline retention after
disconnect, artwork in screenshots and shared registration. This review
records our interpretation. AniList has not endorsed it. Keep the scope
limited to a client for AniList and revisit these points if the provider
changes its guidance or raises a concern. Get owner approval before any
outreach. Recheck the [commercial terms][terms] before monetizing.

The [hosted exchange][design] keeps the client secret on the server and
briefly handles the access token in memory. It sends an S256 challenge
and verifier. We do not rely on AniList enforcing PKCE. The
[privacy notice][privacy] distinguishes manual sign-in from browser sign-in
and covers cookies, request logs, encrypted replies and revocation.
Review the [profile removal instructions][profiles] alongside the desktop
release that introduces saved profiles.

[decision]: https://github.com/4ndrs/anitrack.4ndrs.dev/issues/22
[profiles]: https://github.com/4ndrs/anitrack.4ndrs.dev/pull/14
[terms]: https://docs.anilist.co/guide/terms-of-use
[auth]: https://docs.anilist.co/guide/auth/
[design]: hosted-sign-in.md
[limits]: https://docs.anilist.co/guide/rate-limiting
[covers]: https://docs.anilist.co/reference/object/mediacoverimage
[license]: https://www.iubenda.com/privacy-policy/909656
[page]: ../public/index.html
[privacy]: ../public/privacy/index.html
[gallery]: ../public/media/
[originals]: https://github.com/4ndrs/anitrack/tree/e8097af0e88d03b193290306606ff85fa86a8a4f/docs/previews
[manual]: https://github.com/4ndrs/anitrack/blob/e8097af0e88d03b193290306606ff85fa86a8a4f/README.md#connect-to-anilist
[sync]: https://github.com/4ndrs/anitrack/blob/e8097af0e88d03b193290306606ff85fa86a8a4f/README.md#sync-and-offline-edits
[viewer]: https://github.com/4ndrs/anitrack/blob/e8097af0e88d03b193290306606ff85fa86a8a4f/src/sync.rs#L269-L304
[refresh]: https://github.com/4ndrs/anitrack/blob/e8097af0e88d03b193290306606ff85fa86a8a4f/src/sync.rs#L969-L1046
[add]: https://github.com/4ndrs/anitrack/blob/e8097af0e88d03b193290306606ff85fa86a8a4f/README.md#find-and-add-anime
[delete]: https://github.com/4ndrs/anitrack/blob/e8097af0e88d03b193290306606ff85fa86a8a4f/README.md#delete-an-entry
[local]: https://github.com/4ndrs/anitrack/blob/e8097af0e88d03b193290306606ff85fa86a8a4f/README.md#personal-data-and-backups
[gpl]: https://github.com/4ndrs/anitrack/blob/e8097af0e88d03b193290306606ff85fa86a8a4f/README.md#license
[pacing]: https://github.com/4ndrs/anitrack/blob/e8097af0e88d03b193290306606ff85fa86a8a4f/src/sync.rs#L623-L684
[search]: https://github.com/4ndrs/anitrack/blob/e8097af0e88d03b193290306606ff85fa86a8a4f/src/sync.rs#L719-L745
