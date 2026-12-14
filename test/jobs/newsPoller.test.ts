import { describe, it } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import cron from 'node-cron';
import { isPostSeen, setNewsChannel, setNewsMode } from '../../src/db/database.js';
import { poll, startNewsPoller } from '../../src/jobs/newsPoller.js';
import { OFFICIAL_FEED } from '../../src/utils/steamApi.js';
import type { SteamNewsPost } from '../../src/utils/steamApi.js';
import { captureConsole } from '../helpers/console.js';
import { mockFetch } from '../helpers/fetch.js';
import { createNewsClient } from '../helpers/newsClient.js';

const officialPost: SteamNewsPost = {
    gid: 'official-1',
    title: 'Gameplay Update',
    url: 'https://store.steampowered.com/news/app/1422450/view/1',
    author: 'Yoshi',
    contents: '[p]Intro[/p]\n[ General ]\n- Fixed a bug\n[ Heroes ]\n- Infernus: buffed',
    date: 1761998400,
    feedname: OFFICIAL_FEED,
};

const articlePost: SteamNewsPost = {
    gid: 'article-1',
    title: 'Deadlock tier list',
    url: 'https://example.com/tier-list',
    author: 'A Website',
    contents: '<p>Third party article</p><img src="https://cdn.example.com/article.png">',
    date: 1761998000,
    feedname: 'third_party_feed',
};

// Each test uses its own server IDs, since the database is shared within this file.
let nextId = 0;
const newGuild = (): string => `guild-${++nextId}`;

// Serves the posts from the News API, and returns the URLs of the pages that get fetched.
const mockNews = (t: TestContext, posts: SteamNewsPost[]): string[] => {
    const pages: string[] = [];
    mockFetch(t, (url) => {
        if (url.startsWith('https://api.steampowered.com/')) {
            return Response.json({ appnews: { newsitems: posts } });
        }
        pages.push(url);
        return new Response('<html></html>');
    });
    return pages;
};

describe('news poller', () => {
    it('credits the author, and uses an image from the post before fetching the page', async (t) => {
        captureConsole(t);
        const guild = newGuild();
        setNewsChannel(guild, 'channel-1');
        setNewsMode(guild, 'all');
        const { client, sent } = createNewsClient([guild], { 'channel-1': {} });
        const pages = mockNews(t, [articlePost]);

        await poll(client);
        const embed = sent[0]?.embed?.toJSON();
        assert.equal(embed?.title, 'Deadlock tier list');
        assert.equal(embed?.url, articlePost.url);
        assert.equal(embed?.footer?.text, 'By A Website');
        assert.equal(embed?.image?.url, 'https://cdn.example.com/article.png');
        assert.deepEqual(pages, []);
        assert.equal(isPostSeen(guild, 'steam-api', articlePost.gid), true);
    });

    it('only posts official posts in official mode', async (t) => {
        captureConsole(t);
        const guild = newGuild();
        setNewsChannel(guild, 'channel-1');
        const { client, sent } = createNewsClient([guild], { 'channel-1': {} });
        mockNews(t, [officialPost, articlePost]);

        await poll(client);
        assert.deepEqual(
            sent.map(({ embed }) => embed?.toJSON().title),
            ['Gameplay Update'],
        );
        assert.equal(isPostSeen(guild, 'steam-api', articlePost.gid), false);
    });

    it('also posts third-party articles in all mode, without a thread', async (t) => {
        captureConsole(t);
        const guild = newGuild();
        setNewsChannel(guild, 'channel-1');
        setNewsMode(guild, 'all');
        const { client, sent } = createNewsClient([guild], { 'channel-1': {} });
        mockNews(t, [officialPost, articlePost]);

        await poll(client);
        assert.equal(sent.length, 2);
        assert.ok(sent[0]?.thread);
        assert.equal(sent[1]?.thread, undefined);
    });

    it('logs and carries on when Steam news can not be fetched', async (t) => {
        const output = captureConsole(t);
        const guild = newGuild();
        setNewsChannel(guild, 'channel-1');
        const { client, sent } = createNewsClient([guild], { 'channel-1': {} });
        mockFetch(t, () => new Response('', { status: 503 }));

        await assert.doesNotReject(poll(client));
        assert.deepEqual(sent, []);
        assert.match(output.error[0] ?? '', /News poller failed/);
    });

    it('skips a poll while the previous one is still running', async (t) => {
        const output = captureConsole(t);
        const guild = newGuild();
        setNewsChannel(guild, 'channel-1');
        const { client, sent } = createNewsClient([guild], { 'channel-1': {} });
        let release = (): void => {};
        const steamResponds = new Promise<void>((resolve) => (release = resolve));
        mockFetch(t, async (url) => {
            if (!url.startsWith('https://api.steampowered.com/')) return new Response('');
            await steamResponds;
            return Response.json({ appnews: { newsitems: [officialPost] } });
        });

        const first = poll(client);
        const second = poll(client);
        release();
        await Promise.all([first, second]);
        assert.equal(sent.length, 1);
        assert.match(output.warn[0] ?? '', /previous poll is still running/);
    });

    it('runs the next poll normally after one fails', async (t) => {
        const output = captureConsole(t);
        const guild = newGuild();
        setNewsChannel(guild, 'channel-1');
        const { client, sent } = createNewsClient([guild], { 'channel-1': {} });
        let steamUp = false;
        mockFetch(t, (url) => {
            if (!url.startsWith('https://api.steampowered.com/')) return new Response('');
            return steamUp
                ? Response.json({ appnews: { newsitems: [officialPost] } })
                : new Response('', { status: 503 });
        });

        await poll(client);
        steamUp = true;
        await poll(client);
        assert.equal(sent.length, 1);
        assert.deepEqual(output.warn, []);
    });

    it('runs on startup and then every 5 minutes', (t) => {
        captureConsole(t);
        const { client } = createNewsClient([]);
        mockNews(t, []);
        const schedule = t.mock.method(cron, 'schedule', () => undefined);

        startNewsPoller(client);
        assert.equal(schedule.mock.callCount(), 1);
        assert.equal(schedule.mock.calls[0]?.arguments[0], '*/5 * * * *');
    });
});
