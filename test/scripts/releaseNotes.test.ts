import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { releaseNotes } from '../../scripts/release-notes.mjs';

const changelog = `# Changelog

## [Unreleased]

### Added

- Something new

## [1.1.0] - 2026-11-01

### Fixed

- A fix

## [1.0.0] - 2026-10-01

### Added

- First feature

## [0.9.0] - 2026-09-01

## [0.1.0] - 2026-08-01

Initial release.

[Unreleased]: https://github.com/owner/repo/compare/v1.1.0...HEAD
[1.1.0]: https://github.com/owner/repo/compare/v1.0.0...v1.1.0
`;

// Runs the script from the repository root, like the release workflow does.
const root = fileURLToPath(new URL('../../', import.meta.url));
const runScript = (...args: string[]): ReturnType<typeof spawnSync> =>
    spawnSync(process.execPath, ['scripts/release-notes.mjs', ...args], {
        cwd: root,
        encoding: 'utf-8',
    });

describe('releaseNotes', () => {
    it('return the body of the version section, without its heading', () => {
        assert.equal(releaseNotes(changelog, '1.1.0'), '### Fixed\n\n- A fix');
    });

    it('stop at the next version heading', () => {
        assert.equal(releaseNotes(changelog, '1.0.0'), '### Added\n\n- First feature');
    });

    it('stop at the link references after the last section', () => {
        assert.equal(releaseNotes(changelog, '0.1.0'), 'Initial release.');
    });

    it('match the version exactly', () => {
        assert.throws(() => releaseNotes(changelog, '1.1'), /No "## \[1\.1\]" section/);
        assert.throws(() => releaseNotes(changelog, '1.1.0.1'), /No "## \[1\.1\.0\.1\]" section/);
    });

    it('fail for a missing section', () => {
        assert.throws(() => releaseNotes(changelog, '2.0.0'), /No "## \[2\.0\.0\]" section/);
    });

    it('fail for an empty section', () => {
        assert.throws(
            () => releaseNotes(changelog, '0.9.0'),
            /"## \[0\.9\.0\]" section .* is empty/,
        );
    });

    it('read Windows line endings', () => {
        assert.equal(
            releaseNotes(changelog.replaceAll('\n', '\r\n'), '1.0.0'),
            '### Added\n\n- First feature',
        );
    });
});

describe('release-notes.mjs', () => {
    it('print the real 0.2.1 section from docs/CHANGELOG.md', () => {
        const result = runScript('0.2.1');
        assert.equal(result.status, 0);
        assert.match(
            String(result.stdout),
            /^### Fixed\n\n- Hero pick rates were drastically too low/,
        );
        assert.match(
            String(result.stdout),
            /pinned undici to a patched release via `overrides`\n$/,
        );
        assert.doesNotMatch(String(result.stdout), /## \[/);
    });

    it('exit with an error for a missing section', () => {
        const result = runScript('9.9.9');
        assert.equal(result.status, 1);
        assert.equal(result.stdout, '');
        assert.match(String(result.stderr), /No "## \[9\.9\.9\]" section in the CHANGELOG/);
    });

    it('exit with usage when no version is given', () => {
        const result = runScript();
        assert.equal(result.status, 1);
        assert.match(String(result.stderr), /^Usage: /);
    });
});
