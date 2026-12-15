import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ZodError } from 'zod';
import { fetchOfficialNews } from '../../src/utils/steamRss.js';
import { mockFetch } from '../helpers/fetch.js';

// Three real posts from Steam's RSS feed, December 2026: one with a header image, a Minor
// Update without one, and one with a list.
const fixture = readFileSync(new URL('../fixtures/steamRss.xml', import.meta.url), 'utf8');

const feed = (items: string): string =>
    `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>1422450 RSS Feed</title>${items}</channel></rss>`;

const item = (fields: Record<string, string>): string =>
    `<item>${Object.entries(fields)
        .map(([tag, value]) => `<${tag}>${value}</${tag}>`)
        .join('')}</item>`;

const valid = {
    title: 'Update',
    description: 'Notes',
    pubDate: 'Thu, 10 Dec 2026 20:23:21 +0000',
    guid: 'https://store.steampowered.com/news/app/1422450/view/42',
};

describe('fetchOfficialNews', () => {
    it("fetches Deadlock's RSS feed with a timeout", async (t) => {
        const calls = mockFetch(t, () => new Response(fixture));
        await fetchOfficialNews();
        assert.equal(calls[0]?.url, 'https://store.steampowered.com/feeds/news/app/1422450/');
        assert.ok(calls[0]?.init?.signal instanceof AbortSignal);
    });

    it('returns the posts in feed order, with the ID, URL and date of each', async (t) => {
        mockFetch(t, () => new Response(fixture));
        const posts = await fetchOfficialNews();
        assert.deepEqual(
            posts.map(({ id, url, date }) => ({ id, url, date })),
            [
                {
                    id: '708916870625886389',
                    url: 'https://store.steampowered.com/news/app/1422450/view/708916870625886389',
                    date: 1796934201,
                },
                {
                    id: '680768104678034212',
                    url: 'https://store.steampowered.com/news/app/1422450/view/680768104678034212',
                    date: 1796052223,
                },
                {
                    id: '680766201707627248',
                    url: 'https://store.steampowered.com/news/app/1422450/view/680766201707627248',
                    date: 1793908694,
                },
            ],
        );
    });

    it('trims the space Steam puts before some titles', async (t) => {
        mockFetch(t, () => new Response(fixture));
        const posts = await fetchOfficialNews();
        assert.deepEqual(
            posts.map((post) => post.title),
            ['Holiday Greetings from NYC', 'Minor Update - 11-30-2026', 'Ranked - Beta Season 2'],
        );
    });

    it('uses the header image when there is one', async (t) => {
        mockFetch(t, () => new Response(fixture));
        const posts = await fetchOfficialNews();
        assert.deepEqual(
            posts.map((post) => post.imageUrl),
            [
                'https://clan.akamai.steamstatic.com/images/45164767/71428e840b8f3dbbf9adcae8ee6b9a41226eb3b9.png',
                null,
                'https://clan.akamai.steamstatic.com/images/45164767/39afd583caa4d5429af57e82405b6f48c90e9c67.png',
            ],
        );
    });

    it('turns the HTML of each post into plain text', async (t) => {
        mockFetch(t, () => new Response(fixture));
        const [holiday, minorUpdate] = await fetchOfficialNews();
        assert.match(holiday?.contents ?? '', /^Winter winds have breezed through Manhattan, /);
        assert.match(
            minorUpdate?.contents ?? '',
            /^- Mid-Boss: Rejuvenator crystal drop time no longer depends on the net worth lead of the team that killed the Mid-Boss\n- /,
        );
        for (const post of [holiday, minorUpdate]) assert.doesNotMatch(post?.contents ?? '', /<|&/);
    });

    it('returns a single post as a list, and keeps number-like text as text', async (t) => {
        mockFetch(
            t,
            () =>
                new Response(
                    feed(item({ ...valid, title: '2026', description: '&lt;p&gt;1.50&lt;/p&gt;' })),
                ),
        );
        const posts = await fetchOfficialNews();
        assert.equal(posts.length, 1);
        assert.equal(posts[0]?.id, '42');
        assert.equal(posts[0]?.title, '2026');
        assert.equal(posts[0]?.contents, '1.50');
    });

    it('returns no posts for a feed without items', async (t) => {
        mockFetch(t, () => new Response(feed('')));
        assert.deepEqual(await fetchOfficialNews(), []);
    });

    it('rejects error responses with the status code', async (t) => {
        mockFetch(t, () => new Response('', { status: 503 }));
        await assert.rejects(fetchOfficialNews(), /Steam RSS error: 503/);
    });

    it('rejects a feed whose items are not Steam news posts', async (t) => {
        const invalidItems = [
            item({ ...valid, guid: 'https://store.steampowered.com/news/app/1422450/' }),
            item({ ...valid, pubDate: 'not a date' }),
            item({ title: valid.title, description: valid.description, pubDate: valid.pubDate }),
        ];
        let body = '';
        mockFetch(t, () => new Response(body));

        for (const invalidItem of invalidItems) {
            body = feed(invalidItem);
            await assert.rejects(fetchOfficialNews(), ZodError);
        }
    });

    it('rejects a response that is not an RSS feed', async (t) => {
        mockFetch(t, () => new Response('<html><body>Error</body></html>'));
        await assert.rejects(fetchOfficialNews(), ZodError);
    });
});
