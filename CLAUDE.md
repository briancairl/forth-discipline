# Working on this repository

Project background, architecture and gotchas live in `CONTEXT.md`: read it first.

## Branch names

Every branch must be named `feat/<feature-dependent-name>`: lowercase kebab-case that
says what the change does (e.g. `feat/designer-day-limits`, `feat/strava-sync-retry`).
Never use generated or session names such as `claude/<random-words>`. Pick the name
from the change before the first commit, and use a new branch per change.

CI (`.github/workflows/branch-name.yml`) fails any pull request whose branch does not
match `^feat/[a-z0-9]+(-[a-z0-9]+)*$`. Check locally with `scripts/check_branch_name.sh`.
