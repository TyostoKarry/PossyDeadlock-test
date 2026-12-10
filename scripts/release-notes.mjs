// Prints the release notes for a version: the body of its "## [X.Y.Z]" section in the CHANGELOG,
// without the heading. Fails when the section is missing or empty. The release workflow uses it.
// Usage: node scripts/release-notes.mjs <version> [changelog path]
import { readFileSync } from 'node:fs';

/**
 * Returns the body of the CHANGELOG section for `version`, up to the next "## [" heading or the
 * link references at the end of the file.
 * @param {string} changelog
 * @param {string} version
 * @returns {string}
 */
export const releaseNotes = (changelog, version) => {
    const lines = changelog.split(/\r?\n/);
    const start = lines.findIndex((line) => /^## \[(.+?)\]/.exec(line)?.[1] === version);
    if (start === -1) {
        throw new Error(`No "## [${version}]" section in the CHANGELOG.`);
    }

    const body = [];
    for (const line of lines.slice(start + 1)) {
        if (line.startsWith('## [') || /^\[[^\]]+\]: /.test(line)) break;
        body.push(line);
    }

    const notes = body.join('\n').trim();
    if (!notes) {
        throw new Error(`The "## [${version}]" section in the CHANGELOG is empty.`);
    }
    return notes;
};

if (import.meta.main) {
    const [version, changelogPath = 'docs/CHANGELOG.md'] = process.argv.slice(2);
    if (!version) {
        console.error('Usage: node scripts/release-notes.mjs <version> [changelog path]');
        process.exit(1);
    }
    try {
        console.log(releaseNotes(readFileSync(changelogPath, 'utf-8'), version));
    } catch (error) {
        console.error(error instanceof Error ? error.message : error);
        process.exit(1);
    }
}
