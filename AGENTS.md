# Working on the AniTrack website

Read the [roadmap](https://github.com/4ndrs/anitrack.4ndrs.dev/issues/1)
and the [domain notes](docs/agents/domain.md) before making changes.
Record decisions in the relevant [issue](docs/agents/issue-tracker.md)
so a new session can pick up the work. Use the [triage labels](docs/agents/triage-labels.md).

## Scope

- Keep the page small, personal and accessible. Write in the first person.
  Use the desktop README for current installation instructions.
- Keep local prototypes out of commits for publication. Only use approved
  public screenshots. Never include a private library, credentials, login
  responses or identifying account details in code, screenshots or logs.
- Keep desktop builds and releases independent. Obtain explicit approval
  before deploying, changing DNS or enabling live authentication.

## Checks

There is no application build yet. Check staged changes with
`git diff --cached --check` and inspect the file list. The website workflow
checks required documentation, ignore rules and tracked paths without secrets.
Review relative links and confirm external links point to the intended project.

When adding the page, document how to run it and update CI in the same PR.
Check keyboard navigation, narrow and wide layouts, screenshot descriptions
and the installation paths for both platforms. Keep tests independent of
live accounts. Record any manual checks still needed.
