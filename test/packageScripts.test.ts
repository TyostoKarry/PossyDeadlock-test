import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { scripts } = JSON.parse(
    readFileSync(new URL('../package.json', import.meta.url), 'utf-8'),
) as { scripts: Record<string, string | undefined> };

// A release bundle has the built dist/ and production dependencies only, so the scripts that
// are run from it can't use tsx or the TypeScript source.
describe('npm scripts run from a release bundle', () => {
    for (const name of ['start', 'deploy', 'backup', 'clear-seen']) {
        it(`${name} runs without tsx or src/`, () => {
            const script = scripts[name];
            assert.ok(script, `${name} is missing from package.json`);
            assert.doesNotMatch(script, /tsx|src\/|--import/);
        });
    }
});
