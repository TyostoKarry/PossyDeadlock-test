// Uses a real database file instead of the shared in-memory one, so the test can open the same
// file directly. This covers file-only behavior: WAL mode and pruning backdated seen posts.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { captureConsole } from '../helpers/console.js';
import { mockFetch } from '../helpers/fetch.js';
import { createNewsClient } from '../helpers/newsClient.js';
import { rssFeed } from '../helpers/rssFeed.js';

const dir = mkdtempSync(join(tmpdir(), 'possydeadlock-'));
const dbPath = join(dir, 'database.sqlite');
process.env.DB_PATH = dbPath;
const database = await import('../../src/db/database.js');
const { pollOfficialNews } = await import('../../src/jobs/newsPoller.js');
describe('the database file', () => {
    let direct: DatabaseSync;

    before(() => {
        direct = new DatabaseSync(dbPath);
    });

    after(() => {
        direct.close();
        rmSync(dir, { recursive: true, force: true });
    });

    it('runs in WAL mode', () => {
        assert.deepEqual(
            { ...direct.prepare('PRAGMA journal_mode').get() },
            { journal_mode: 'wal' },
        );
    });

    const backdate = (postId: string, age: string): void => {
        direct
            .prepare("UPDATE seen_posts SET seen_at = datetime('now', ?) WHERE post_id = ?")
            .run(age, postId);
    };

    it('prunes seen posts older than 30 days that are no longer in the feed', () => {
        database.markPostSeen('guild-1', 'steam-api', 'old-gone');
        database.markPostSeen('guild-1', 'steam-api', 'old-in-feed');
        database.markPostSeen('guild-1', 'steam-api', 'recent');
        backdate('old-gone', '-31 days');
        backdate('old-in-feed', '-31 days');
        backdate('recent', '-29 days');

        database.pruneSeenPosts('steam-api', ['old-in-feed', 'something-else']);
        assert.equal(database.isPostSeen('guild-1', 'steam-api', 'old-gone'), false);
        assert.equal(database.isPostSeen('guild-1', 'steam-api', 'old-in-feed'), true);
        assert.equal(database.isPostSeen('guild-1', 'steam-api', 'recent'), true);
    });

    it('prunes nothing when the feed is empty', () => {
        database.markPostSeen('guild-2', 'steam-api', 'old');
        backdate('old', '-31 days');

        database.pruneSeenPosts('steam-api', []);
        assert.equal(database.isPostSeen('guild-2', 'steam-api', 'old'), true);
    });

    it("prunes only the given source's seen posts", () => {
        database.markPostSeen('guild-4', 'steam-api', 'old-api');
        database.markPostSeen('guild-4', 'steam-rss', 'old-rss');
        backdate('old-api', '-31 days');
        backdate('old-rss', '-31 days');

        database.pruneSeenPosts('steam-rss', ['something-else']);
        assert.equal(database.isPostSeen('guild-4', 'steam-api', 'old-api'), true);
        assert.equal(database.isPostSeen('guild-4', 'steam-rss', 'old-rss'), false);
    });

    it('keeps an old post that is still in the feed when polling, so it is not posted again', async (t) => {
        captureConsole(t);
        // Numbers, since the RSS feed's post IDs are.
        const [quiet, droppedOut] = ['101', '102'];
        database.setNewsChannel('guild-3', 'channel-1');
        database.markPostSeen('guild-3', 'steam-rss', quiet);
        database.markPostSeen('guild-3', 'steam-rss', droppedOut);
        backdate(quiet, '-60 days');
        backdate(droppedOut, '-60 days');
        const feed = rssFeed([
            { id: quiet, title: 'Quiet', description: '<p>Text</p>', date: 1761998400 },
        ]);
        mockFetch(t, () => new Response(feed));
        const { client, sent } = createNewsClient(['guild-3'], { 'channel-1': {} });

        await pollOfficialNews(client);
        assert.deepEqual(sent, []);
        assert.equal(database.isPostSeen('guild-3', 'steam-rss', quiet), true);
        assert.equal(database.isPostSeen('guild-3', 'steam-rss', droppedOut), false);
    });
});
