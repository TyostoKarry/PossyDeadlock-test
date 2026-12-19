# Releasing

How to cut a release once all the work for it is already merged into `main`. Four steps: **prepare issue → prepare PR → tag → check the release.** Pushing the tag runs the release workflow, which publishes the GitHub release.

> **Version number** ([SemVer](https://semver.org/)):
> - **major** (`N.0.0`): breaking changes, such as removed or renamed commands, or config/env changes that need manual action. Applies from 1.0.0 onward; before that, breaking changes go in a minor.
> - **minor** (`x.N.0`): new commands or features, behavior changes. Don't bundle features into a patch.
> - **patch** (`x.y.N`): bug fixes, security fixes, dependency/Node updates, docs-only changes. Nothing new for users.

---

## 1. Prepare vX.Y.Z issue

After the release's change issues are merged, open an issue with the [**Release** template](https://github.com/TyostoKarry/PossyDeadlock/issues/new?template=release.md). It's prefilled with the version bump + changelog finalize steps, so just replace every `X.Y.Z` with the version (title included).

## 2. Prepare vX.Y.Z PR

Branch off `main` (e.g. `prepare-vXYZ-release-version-bump-and-changelog`), then do the three changes.

### a. Bump the version

```bash
npm version X.Y.Z --no-git-tag-version
```

Updates **both** `package.json` and `package-lock.json` version fields — no install, no git commit/tag.

> Hand-edited `package.json` first? → `npm version` errors "Version not changed". Revert the edit and rerun, or just sync the lock with `npm install --package-lock-only`.

### b. Finalize the CHANGELOG (`docs/CHANGELOG.md`)

[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) format. At release:

1. Rename `## [Unreleased]` → `## [X.Y.Z] - YYYY-MM-DD` (use the actual tag date), then add a new empty `## [Unreleased]` above it.
2. Confirm **every merged change is represented**. Categories in order, omitting empty ones: **Added / Changed / Deprecated / Removed / Fixed / Security**.
   - **Entries don't add themselves.** A PR that didn't touch the changelog (e.g. a security PR) still needs its entry written here.
3. Change the `[Unreleased]` link to `compare/vX.Y.Z...HEAD`, and add `[X.Y.Z]: …/compare/v<prev>...vX.Y.Z` below it.

### c. Finalize UPGRADING (`docs/UPGRADING.md`)

1. Rename `## [Unreleased]` → `## [X.Y.Z] - YYYY-MM-DD`, with the same date as the CHANGELOG, then add a new empty `## [Unreleased]` above it.
2. Confirm every step someone running the bot has to take is there: new `.env` settings, manual steps, Discord Developer Portal changes. If there's nothing to do, write `No manual steps.`; an empty section fails the release.

A test checks that UPGRADING.md and the CHANGELOG have exactly the same `## [` headings, so a heading renamed in only one of them, or with a different date, fails `npm test`.

The release workflow builds the release notes from the `[X.Y.Z]` CHANGELOG section under a **Changes** heading, followed by the `[X.Y.Z]` UPGRADING section under an **Upgrading** heading, and fails if either is missing or empty. To preview them: `node scripts/release-notes.mjs X.Y.Z`.

### d. Commit & open the PR

Version first, then changelog and upgrade steps (separate commits):

```bash
npm run format && npm run lint && npm run build && npm test

git add package.json package-lock.json
git commit -m "Bump version to X.Y.Z"

git add docs/CHANGELOG.md docs/UPGRADING.md
git commit -m "Finalize changelog and upgrade steps for X.Y.Z"
```

PR body: `## Summary` bullets + `close #<prep-issue>`. Merge into `main`.

## 3. Tag

Lightweight tags (consistent with all prior releases). On `main`, in sync with `origin/main`:

```bash
git checkout main && git pull
git tag vX.Y.Z
git push origin vX.Y.Z
```

## 4. Check the release

Pushing the tag starts the [release workflow](../.github/workflows/release.yml) (**Actions → Release**). It:

1. Fails unless the tag is `v` + the `package.json` version.
2. Builds the release notes from the `[X.Y.Z]` sections of the CHANGELOG and UPGRADING.md.
3. Runs format, lint, typecheck and the tests.
4. Builds, and assembles the bundle from the built code, production dependencies, `package.json`, `package-lock.json`, `ecosystem.config.cjs`, `.env.example`, `.nvmrc`, `scripts/backup.mjs`, `scripts/update.sh`, `README.md`, `LICENSE` and `docs/`.
5. Imports every module of the packed bundle, which fails if a runtime dependency is only a dev dependency.
6. Publishes the GitHub release `vX.Y.Z`, marked **Latest**, with `possydeadlock-vX.Y.Z.tar.gz` and `possydeadlock-vX.Y.Z.tar.gz.sha256`.

When it's done, open the release and check its title, notes and the two files.

**If the workflow fails:**
- For a temporary problem (a network error, GitHub being down), use **Re-run jobs**. If the release already exists, the re-run replaces its files instead of creating it again.
- If something in the code has to change, fix it on `main` through a PR, then move the tag to the fixed commit: `git tag -d vX.Y.Z && git push origin :refs/tags/vX.Y.Z`, then tag and push again as in step 3.

Update production as described in [DEPLOYMENT.md § Updating](DEPLOYMENT.md#updating).

---

## Release checklist

- [ ] Release's change issues merged into `main`
- [ ] Prepare-vX.Y.Z issue filed (Release template)
- [ ] `npm version X.Y.Z --no-git-tag-version` (bumps package.json + lock)
- [ ] CHANGELOG: `[Unreleased]` → `[X.Y.Z] - <date>`, new empty `[Unreleased]` added, every change represented, compare links updated
- [ ] UPGRADING: `[Unreleased]` → `[X.Y.Z] - <date>` (same date), new empty `[Unreleased]` added, every step listed or `No manual steps.`
- [ ] `node scripts/release-notes.mjs X.Y.Z` prints the notes with an **Upgrading** part
- [ ] `npm run format && npm run lint && npm run build && npm test` clean
- [ ] Prepare PR merged into `main`
- [ ] `git checkout main && git pull && git tag vX.Y.Z && git push origin vX.Y.Z`
- [ ] Release workflow passed (**Actions → Release**)
- [ ] GitHub Release `vX.Y.Z` has the `[X.Y.Z]` notes, is marked **Latest**, and has `possydeadlock-vX.Y.Z.tar.gz` and its `.sha256`
- [ ] Production updated with `./scripts/update.sh vX.Y.Z`, plus the release's UPGRADING steps (DEPLOYMENT.md § Updating)
