---
name: Release
about: Prepare a release (version bump, changelog and upgrade steps), see docs/RELEASING.md
title: "Prepare vX.Y.Z release: version bump and changelog"
labels: []
---

## Overview

Prepare the codebase for the vX.Y.Z release: sync `package.json`'s version with the release and finalize the CHANGELOG's `X.Y.Z` entry.

## Background

- `package.json`'s `version` needs to match the `vX.Y.Z` tag.
- `docs/CHANGELOG.md` has an `[Unreleased]` section that needs finalizing as `[X.Y.Z]`.
- `docs/UPGRADING.md` has an `[Unreleased]` section that needs finalizing as `[X.Y.Z]`.

## Implementation

- Bump `package.json` version to `X.Y.Z` (`/help` surfaces it automatically via `src/utils/version.ts` — no code change).
- Finalize `docs/CHANGELOG.md`: rename `## [Unreleased]` → `## [X.Y.Z] - <date>`, add a new empty `## [Unreleased]` above it, update the compare links, and confirm every merged change has an entry.
- Finalize `docs/UPGRADING.md`: rename `## [Unreleased]` → `## [X.Y.Z] - <date>` with the same date as the CHANGELOG, add a new empty `## [Unreleased]` above it, and write `No manual steps.` if the release needs nothing done by hand.

## Notes

- Depends on the release's other issues being merged first.
- The release workflow builds the release notes from the `[X.Y.Z]` sections of the CHANGELOG and UPGRADING.md, and fails if either is missing or empty. Preview them with `node scripts/release-notes.mjs X.Y.Z`.
- After this PR merges, tag `vX.Y.Z` and push the tag. The release workflow publishes the release with the bundle; check it, then update production with `./scripts/update.sh vX.Y.Z`.

## Documentation

- None.
