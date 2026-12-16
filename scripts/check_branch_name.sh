#!/usr/bin/env bash
# Checks that a branch name follows the project convention:
#
#   feat/<feature-dependent-name>
#
# where the name is lowercase kebab-case describing the change, e.g.
# feat/designer-day-limits or feat/strava-sync-retry.
#
# Usage: scripts/check_branch_name.sh [branch]
# With no argument, checks the currently checked-out branch.
set -euo pipefail

branch="${1:-$(git rev-parse --abbrev-ref HEAD)}"
pattern='^feat/[a-z0-9]+(-[a-z0-9]+)*$'

# The default branch itself is exempt.
if [[ "$branch" == "main" ]]; then
  exit 0
fi

if [[ "$branch" =~ $pattern ]]; then
  echo "Branch name OK: $branch"
  exit 0
fi

cat >&2 <<MSG
Branch name '$branch' does not follow the convention.

Branches must be named:  feat/<feature-dependent-name>
  - lowercase letters, digits and single hyphens (kebab-case)
  - the name says what the change does, e.g. feat/designer-day-limits

Rename with:  git branch -m feat/<name>
MSG
exit 1
