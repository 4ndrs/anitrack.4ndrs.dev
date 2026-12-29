# Triage labels

Use the GitHub label that matches each role.

| Role | GitHub label | Meaning |
| --- | --- | --- |
| `needs-triage` | `needs-triage` | A maintainer needs to evaluate the issue. |
| `needs-info` | `needs-info` | The reporter needs to provide more information. |
| `ready-for-agent` | `ready-for-agent` | An agent can implement the issue independently. |
| `ready-for-human` | `ready-for-human` | A human needs to implement the issue. |
| `wontfix` | `wontfix` | The team has decided against taking action. |

Use one triage label per issue. A design choice or a security decision
belongs under `ready-for-human`. Check blockers separately before starting.

For PRs, use `needs-testing` after checks pass. The owner applies `tested`
or `changes-requested`. The approval workflow records the exact tested
commit and invalidates the label on a new revision.
