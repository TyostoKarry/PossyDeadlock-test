import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { releaseNotes, versionSection } from '../../scripts/release-notes.mjs';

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

const upgrading = `# Upgrading

What to do for each release.

## [Unreleased]

## [1.1.0] - 2026-11-01

### Settings

- Add \`NEW_SETTING\` to \`.env\`.

## [1.0.0] - 2026-10-01

No manual steps.

## [0.9.0] - 2026-09-01

## [0.1.0] - 2026-08-01

No manual steps.
`;

// Runs the script from the repository root, like the release workflow does.
const root = fileURLToPath(new URL('../../', import.meta.url));
const runScript = (...args: string[]): ReturnType<typeof spawnSync> =>
    spawnSync(process.execPath, ['scripts/release-notes.mjs', ...args], {
        cwd: root,
        encoding: 'utf-8',
    });

describe('versionSection', () => {
    it('return the body of the version section, without its heading', () => {
        assert.equal(versionSection(changelog, '1.1.0', 'CHANGELOG.md'), '### Fixed\n\n- A fix');
    });

    it('stop at the next version heading', () => {
        assert.equal(
            versionSection(changelog, '1.0.0', 'CHANGELOG.md'),
            '### Added\n\n- First feature',
        );
    });

    it('stop at the link references after the last section', () => {
        assert.equal(versionSection(changelog, '0.1.0', 'CHANGELOG.md'), 'Initial release.');
    });

    it('read the last section of a file without link references', () => {
        assert.equal(versionSection(upgrading, '0.1.0', 'UPGRADING.md'), 'No manual steps.');
    });

    it('match the version exactly', () => {
        assert.throws(
            () => versionSection(changelog, '1.1', 'CHANGELOG.md'),
            /No "## \[1\.1\]" section in CHANGELOG\.md/,
        );
        assert.throws(
            () => versionSection(changelog, '1.1.0.1', 'CHANGELOG.md'),
            /No "## \[1\.1\.0\.1\]" section in CHANGELOG\.md/,
        );
    });

    it('fail for a missing section, naming the file', () => {
        assert.throws(
            () => versionSection(upgrading, '2.0.0', 'UPGRADING.md'),
            /No "## \[2\.0\.0\]" section in UPGRADING\.md\./,
        );
    });

    it('fail for an empty section, naming the file', () => {
        assert.throws(
            () => versionSection(changelog, '0.9.0', 'CHANGELOG.md'),
            /The "## \[0\.9\.0\]" section in CHANGELOG\.md is empty\./,
        );
    });

    it('read Windows line endings', () => {
        assert.equal(
            versionSection(changelog.replaceAll('\n', '\r\n'), '1.0.0', 'CHANGELOG.md'),
            '### Added\n\n- First feature',
        );
    });
});

describe('releaseNotes', () => {
    it('put the changes and the upgrade steps under their own headings', () => {
        assert.equal(
            releaseNotes(changelog, upgrading, '1.1.0'),
            '## Changes\n\n### Fixed\n\n- A fix\n\n## Upgrading\n\n### Settings\n\n- Add `NEW_SETTING` to `.env`.',
        );
    });

    it('include a section that says there are no manual steps', () => {
        assert.equal(
            releaseNotes(changelog, upgrading, '1.0.0'),
            '## Changes\n\n### Added\n\n- First feature\n\n## Upgrading\n\nNo manual steps.',
        );
    });

    it('fail when UPGRADING.md has no section for a version the CHANGELOG has', () => {
        assert.throws(
            () => releaseNotes(changelog, '# Upgrading\n', '1.1.0'),
            /No "## \[1\.1\.0\]" section in UPGRADING\.md/,
        );
    });

    it('fail when the UPGRADING.md section is empty', () => {
        assert.throws(
            () => releaseNotes(changelog, upgrading, 'Unreleased'),
            /The "## \[Unreleased\]" section in UPGRADING\.md is empty/,
        );
    });
});

describe('release-notes.mjs', () => {
    let dir = '';
    let changelogPath = '';
    let upgradingPath = '';

    before(() => {
        dir = mkdtempSync(join(tmpdir(), 'release-notes-'));
        changelogPath = join(dir, 'CHANGELOG.md');
        upgradingPath = join(dir, 'UPGRADING.md');
        writeFileSync(changelogPath, changelog);
        writeFileSync(upgradingPath, upgrading);
    });

    after(() => rmSync(dir, { recursive: true, force: true }));

    it('print the notes from the given files', () => {
        const result = runScript('1.1.0', changelogPath, upgradingPath);
        assert.equal(result.status, 0);
        assert.equal(
            result.stdout,
            '## Changes\n\n### Fixed\n\n- A fix\n\n## Upgrading\n\n### Settings\n\n- Add `NEW_SETTING` to `.env`.\n',
        );
    });

    it('exit with an error for a missing section', () => {
        const result = runScript('9.9.9', changelogPath, upgradingPath);
        assert.equal(result.status, 1);
        assert.equal(result.stdout, '');
        assert.match(String(result.stderr), /No "## \[9\.9\.9\]" section in CHANGELOG\.md/);
    });

    it('exit with an error for a missing file', () => {
        const result = runScript('1.1.0', changelogPath, join(dir, 'missing.md'));
        assert.equal(result.status, 1);
        assert.match(String(result.stderr), /ENOENT.*missing\.md/);
    });

    it('exit with usage when no version is given', () => {
        const result = runScript();
        assert.equal(result.status, 1);
        assert.match(String(result.stderr), /^Usage: /);
    });
});

describe('the real CHANGELOG.md and UPGRADING.md', () => {
    const readDoc = (name: string): string => readFileSync(join(root, 'docs', name), 'utf-8');
    const versionHeadings = (text: string): string[] =>
        text.split(/\r?\n/).filter((line) => line.startsWith('## ['));

    it('have the same version headings, dates included', () => {
        const changelogHeadings = versionHeadings(readDoc('CHANGELOG.md'));
        assert.equal(changelogHeadings[0], '## [Unreleased]');
        assert.deepEqual(versionHeadings(readDoc('UPGRADING.md')), changelogHeadings);
    });

    it('give the real 0.2.1 release notes', () => {
        const result = runScript('0.2.1');
        assert.equal(result.status, 0);
        assert.match(
            String(result.stdout),
            /^## Changes\n\n### Fixed\n\n- Hero pick rates were drastically too low/,
        );
        assert.match(
            String(result.stdout),
            /via `overrides`\n\n## Upgrading\n\n### Manual steps\n\n- Update Node\.js to 24\.17\.0 or newer before `npm ci`\. `npm ci` refuses to install on an older version\.\n$/,
        );
    });
});
