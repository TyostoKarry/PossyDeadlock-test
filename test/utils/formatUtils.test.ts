import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    encodePostUrl,
    extractNewsImageUrl,
    fetchNewsOgImageUrl,
    formatRelativeTime,
    htmlToText,
    pingRoleMention,
    splitIntoSections,
    stripHtml,
} from '../../src/utils/formatUtils.js';
import { mockFetch } from '../helpers/fetch.js';

const MESSAGE_LIMIT = 2000;

describe('encodePostUrl', () => {
    it('keeps valid http and https URLs', () => {
        const url = 'https://store.steampowered.com/news/app/1422450/view/123';
        assert.equal(encodePostUrl(url), url);
        assert.equal(encodePostUrl('http://example.com/'), 'http://example.com/');
    });

    it('encodes characters that are not allowed in URLs', () => {
        assert.equal(encodePostUrl('https://example.com/a b'), 'https://example.com/a%20b');
    });

    it('rejects other schemes and invalid URLs', () => {
        assert.equal(encodePostUrl('javascript:alert(1)'), null);
        assert.equal(encodePostUrl('ftp://example.com/file'), null);
        assert.equal(encodePostUrl('not a url'), null);
        assert.equal(encodePostUrl(''), null);
    });
});

describe('extractNewsImageUrl', () => {
    it('returns the first image source', () => {
        const content =
            '<p>Text</p><img class="banner" src="https://cdn.example.com/a.png"><img src="https://cdn.example.com/b.png">';
        assert.equal(extractNewsImageUrl(content), 'https://cdn.example.com/a.png');
    });

    it('returns null when there is no image', () => {
        assert.equal(extractNewsImageUrl('<p>No images here</p>'), null);
    });
});

describe('fetchNewsOgImageUrl', () => {
    it('returns the og:image of the page', async (t) => {
        const calls = mockFetch(
            t,
            () =>
                new Response(
                    '<html><head><meta property="og:image" content="https://cdn.example.com/og.png"></head></html>',
                ),
        );
        assert.equal(
            await fetchNewsOgImageUrl('https://example.com/post'),
            'https://cdn.example.com/og.png',
        );
        assert.equal(calls[0]?.url, 'https://example.com/post');
    });

    it('returns null when the page has no og:image', async (t) => {
        mockFetch(t, () => new Response('<html></html>'));
        assert.equal(await fetchNewsOgImageUrl('https://example.com/post'), null);
    });

    it('returns null for error responses and failed requests', async (t) => {
        mockFetch(t, () => new Response('Not found', { status: 404 }));
        assert.equal(await fetchNewsOgImageUrl('https://example.com/post'), null);

        mockFetch(t, () => {
            throw new TypeError('fetch failed');
        });
        assert.equal(await fetchNewsOgImageUrl('https://example.com/post'), null);
    });
});

describe('stripHtml', () => {
    it('turns paragraphs into line breaks and removes formatting tags', () => {
        assert.equal(
            stripHtml('[p]Hello [b]world[/b][/p][p]<a href="https://x">link</a>[/p]'),
            'Hello world\nlink',
        );
    });

    it('removes Steam clan images and other bracket tags', () => {
        assert.equal(
            stripHtml('{STEAM_CLAN_IMAGE}/123/abc.png Text [url=https://x]here[/url]'),
            'Text here',
        );
    });

    it('removes escaping backslashes and collapses blank lines', () => {
        assert.equal(stripHtml('First\n\n\n\nSecond \\[x'), 'First\n\nSecond [x');
    });
});

// Excerpts from real posts in Steam's RSS feed, December 2026.
describe('htmlToText', () => {
    it('ends a line at each paragraph and keeps empty paragraphs as blank lines', () => {
        const html =
            '<p class="bb_paragraph">- Hero base health reduced by 8%.</p><p class="bb_paragraph">- Bullet damage growth per boon increased for all heroes by 5%</p><p class="bb_paragraph"></p><p class="bb_paragraph">- First kill bounty increased</p>';
        assert.equal(
            htmlToText(html),
            '- Hero base health reduced by 8%.\n- Bullet damage growth per boon increased for all heroes by 5%\n\n- First kill bounty increased',
        );
    });

    it('drops images and starts the text after them', () => {
        const html =
            '<img src="https://clan.akamai.steamstatic.com/images/45164767/fb709e88002782300e59984d73975e4869bb3688/english.png" data-fallback-src="https://clan.akamai.steamstatic.com/images/45164767/fb709e88002782300e59984d73975e4869bb3688.png" onerror="this.onerror=null; this.src=this.dataset.fallbackSrc;"><br>Winter winds have breezed through Manhattan.';
        assert.equal(htmlToText(html), 'Winter winds have breezed through Manhattan.');
    });

    it('puts headings on their own line and keeps the text of bold and italic', () => {
        const html =
            'curious <i>Halloween Cauldrons</i> that grant willing trick-or-treaters delicious candy.</p><div class="bb_h3"><b>New this year - Halloween Cauldrons:</b></div><p class="bb_paragraph">As you walk down the streets of Manhattan</p>';
        assert.equal(
            htmlToText(html),
            'curious Halloween Cauldrons that grant willing trick-or-treaters delicious candy.\nNew this year - Halloween Cauldrons:\nAs you walk down the streets of Manhattan',
        );
    });

    it('turns list items into "- " lines that stay together', () => {
        const html =
            'points, 30+15=45).<br><br><br><b>Ranked Leaderboards:</b></p><ul class="bb_ul"><li><p class="bb_paragraph"> We\'ve reworked the backend to how leaderboards work to fix numerous bugs.</p></li><li><p class="bb_paragraph"> Each Ranked season now has its own leaderboard.</p></li></ul>';
        assert.equal(
            htmlToText(html),
            "points, 30+15=45).\n\nRanked Leaderboards:\n\n- We've reworked the backend to how leaderboards work to fix numerous bugs.\n- Each Ranked season now has its own leaderboard.",
        );
    });

    it('keeps the text of links', () => {
        const html =
            'that marks the end of our <a class="bb_link" href="https://steamcommunity.com/linkfilter/?u=https%3A%2F%2Fwww.playdeadlock.com%2Fcityneversleeps" target="_blank" rel=" noopener" >City Never Sleeps</a> releases.';
        assert.equal(htmlToText(html), 'that marks the end of our City Never Sleeps releases.');
    });

    it('decodes HTML entities, and leaves unknown ones as they are', () => {
        assert.equal(
            htmlToText(
                'Q&amp;A: 5 &lt; 6 &gt; 4, &quot;Rat King&quot; &#39;s &#x2014; done&nbsp;now &zzz;',
            ),
            'Q&A: 5 < 6 > 4, "Rat King" \'s — done now &zzz;',
        );
    });

    it('gives text that splitIntoSections splits at the patch note sections', () => {
        const html =
            '<p class="bb_paragraph">Patch intro.</p><p class="bb_paragraph"></p><p class="bb_paragraph"><b>\\[ General ]</b></p><p class="bb_paragraph"></p><p class="bb_paragraph">- Hero base health reduced by 8%.</p><p class="bb_paragraph"></p><p class="bb_paragraph"><b>\\[ Heroes ]</b></p><p class="bb_paragraph"></p><p class="bb_paragraph">- Abrams: Shoulder Charge - Fixed enemies stunned by the charge not being slowed</p>';
        assert.deepEqual(splitIntoSections(htmlToText(html)), [
            'Patch intro.',
            '[ General ]\n\n- Hero base health reduced by 8%.',
            '[ Heroes ]\n\n- Abrams: Shoulder Charge - Fixed enemies stunned by the charge not being slowed',
        ]);
    });
});

describe('splitIntoSections', () => {
    it('splits at section headers and keeps the header with its section', () => {
        assert.deepEqual(
            splitIntoSections('Intro text\n[ General ]\n- fix one\n[ Heroes ]\n- buff'),
            ['Intro text', '[ General ]\n\n- fix one', '[ Heroes ]\n\n- buff'],
        );
    });

    it('recognizes escaped headers', () => {
        assert.deepEqual(splitIntoSections('\\[ General ]\n- fix'), ['[ General ]\n\n- fix']);
    });

    it('returns text without headers as one section', () => {
        assert.deepEqual(splitIntoSections('Just text, no headers'), ['Just text, no headers']);
    });

    it('splits a section longer than the message limit at line breaks', () => {
        const lines = Array.from({ length: 300 }, (_, i) => `- change number ${i}`);
        const chunks = splitIntoSections(`[ Big ]\n${lines.join('\n')}`);

        assert.ok(chunks.length > 1);
        for (const chunk of chunks) assert.ok(chunk.length <= MESSAGE_LIMIT, `${chunk.length}`);
        assert.ok(chunks[0]?.startsWith('[ Big ]'));
        // Every line survives, in order, and none is cut in half.
        const output = chunks.flatMap((chunk) => chunk.split('\n')).filter((line) => line);
        assert.deepEqual(output, ['[ Big ]', ...lines]);
    });

    it('splits a section that is only slightly over the message limit', () => {
        const lines = Array.from(
            { length: 70 },
            (_, i) => `- change ${String(i).padStart(2, '0')} ${'x'.repeat(16)}`,
        );
        const section = `[ Big ]\n${lines.join('\n')}`;
        assert.ok(section.length > MESSAGE_LIMIT && section.length < MESSAGE_LIMIT + 200);

        const chunks = splitIntoSections(section);
        assert.equal(chunks.length, 2);
        for (const chunk of chunks) assert.ok(chunk.length <= MESSAGE_LIMIT, `${chunk.length}`);
    });

    it('always returns at least one chunk', () => {
        assert.deepEqual(splitIntoSections(''), ['']);
    });
});

describe('formatRelativeTime', () => {
    const now = Date.parse('2026-11-01T12:00:00.000Z');
    // The database stores UTC timestamps as 'YYYY-MM-DD HH:MM:SS'.
    const secondsAgo = (seconds: number): string =>
        new Date(now - seconds * 1000).toISOString().slice(0, 19).replace('T', ' ');

    it('picks the largest whole unit', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now });
        const cases: [number, string][] = [
            [0, 'just now'],
            [59, 'just now'],
            [60, '1m ago'],
            [59 * 60 + 59, '59m ago'],
            [60 * 60, '1h ago'],
            [24 * 60 * 60 - 1, '23h ago'],
            [24 * 60 * 60, '1d ago'],
            [10 * 24 * 60 * 60, '10d ago'],
        ];
        for (const [seconds, expected] of cases) {
            assert.equal(formatRelativeTime(secondsAgo(seconds)), expected, `${seconds}s`);
        }
    });
});

describe('pingRoleMention', () => {
    it('mentions a role by its ID', () => {
        assert.equal(pingRoleMention('r1', 'g1'), '<@&r1>');
    });

    it('uses @everyone for the @everyone role, which has the server ID', () => {
        assert.equal(pingRoleMention('g1', 'g1'), '@everyone');
    });
});
