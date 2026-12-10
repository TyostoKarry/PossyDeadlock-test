// Prints the release notes for a version: its section from the CHANGELOG under a "## Changes"
// heading, then its section from UPGRADING.md under "## Upgrading". Fails when either section is
// missing or empty. The release workflow uses it.
// Usage: node scripts/release-notes.mjs <version> [changelog path] [upgrading path]
import { readFileSync } from 'node:fs';

/**
 * Returns the body of the "## [version]" section of a file laid out like the CHANGELOG, up to the
 * next "## [" heading or the link references at the end of the file.
 * @param {string} text
 * @param {string} version
 * @param {string} fileName names the file in error messages
 * @returns {string}
 */
export const versionSection = (text, version, fileName) => {
    const lines = text.split(/\r?\n/);
    const start = lines.findIndex((line) => /^## \[(.+?)\]/.exec(line)?.[1] === version);
    if (start === -1) {
        throw new Error(`No "## [${version}]" section in ${fileName}.`);
    }

    const body = [];
    for (const line of lines.slice(start + 1)) {
        if (line.startsWith('## [') || /^\[[^\]]+\]: /.test(line)) break;
        body.push(line);
    }

    const section = body.join('\n').trim();
    if (!section) {
        throw new Error(`The "## [${version}]" section in ${fileName} is empty.`);
    }
    return section;
};

/**
 * Returns the release notes for `version`: what changed, then what to do when upgrading.
 * @param {string} changelog
 * @param {string} upgrading
 * @param {string} version
 * @returns {string}
 */
export const releaseNotes = (changelog, upgrading, version) =>
    [
        '## Changes',
        versionSection(changelog, version, 'CHANGELOG.md'),
        '## Upgrading',
        versionSection(upgrading, version, 'UPGRADING.md'),
    ].join('\n\n');

if (import.meta.main) {
    const [version, changelogPath = 'docs/CHANGELOG.md', upgradingPath = 'docs/UPGRADING.md'] =
        process.argv.slice(2);
    if (!version) {
        console.error(
            'Usage: node scripts/release-notes.mjs <version> [changelog path] [upgrading path]',
        );
        process.exit(1);
    }
    try {
        const changelog = readFileSync(changelogPath, 'utf-8');
        const upgrading = readFileSync(upgradingPath, 'utf-8');
        console.log(releaseNotes(changelog, upgrading, version));
    } catch (error) {
        console.error(error instanceof Error ? error.message : error);
        process.exit(1);
    }
}
