# AniTrack terminology

- **AniTrack** is the desktop client. It keeps a local library, sends changes
  to AniList and stores the access token in the OS credential store.
- **AniList** is the service that manages accounts and authorizes access.
- **Project page** means the public website planned for anitrack.4ndrs.dev.
  It introduces the desktop client, shows the interface and links to setup
  instructions. It does not host a user's library.
- **Browser sign-in** is a proposed way for the desktop client to connect
  to AniList. The callback would handle the return from authorization.
  Its security design requires separate review before implementation.

Keep desktop support, Apple signing and distribution changes in the desktop
project. Update website claims only after the relevant release is verified.
