import { describe, it } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import cron from 'node-cron';
import { isPostSeen, markPostSeen, setNewsChannel, setNewsMode } from '../../src/db/database.js';
import {
    pollOfficialNews,
    pollThirdPartyNews,
    startNewsPollers,
} from '../../src/jobs/newsPoller.js';
import { OFFICIAL_FEED } from '../../src/utils/steamApi.js';
import type { SteamNewsPost } from '../../src/utils/steamApi.js';
import { captureConsole } from '../helpers/console.js';
import { mockFetch } from '../helpers/fetch.js';
import { createNewsClient } from '../helpers/newsClient.js';
import type { FakeNewsClient, SentMessage } from '../helpers/newsClient.js';
import { postUrl, rssFeed } from '../helpers/rssFeed.js';
import type { RssPost } from '../helpers/rssFeed.js';

const patchPost: RssPost = {
    id: '2001',
    title: 'Gameplay Update',
    description:
        '<p class="bb_paragraph">Intro</p><p class="bb_paragraph"><b>\\[ General ]</b></p><p class="bb_paragraph">- Fixed a bug</p>',
    date: 1761998400,
    imageUrl: 'https://cdn.example.com/header.png',
};

// The same post in the News API, which has its own ID for it.
const patchPostInApi: SteamNewsPost = {
    gid: '1001',
    title: 'Gameplay Update',
    url: postUrl('2001'),
    author: 'Yoshi',
    contents: '[p]Intro[/p]\n[ General ]\n- Fixed a bug',
    date: 1761998400,
    feedname: OFFICIAL_FEED,
};

const articlePost: SteamNewsPost = {
    gid: '1002',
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

// A server with a news channel, and a client that is only in that server.
const setUpGuild = (mode: 'official' | 'all' = 'official'): FakeNewsClient & { guild: string } => {
    const guild = newGuild();
    setNewsChannel(guild, 'channel-1');
    setNewsMode(guild, mode);
    return { guild, ...createNewsClient([guild], { 'channel-1': {} }) };
};

interface FakeSteam {
    // Null makes that source fail.
    rss: RssPost[] | null;
    api: SteamNewsPost[] | null;
    // The other pages fetched, which are the posts' own.
    pages: string[];
}

// Both of Steam's news sources. Tests can change what they return between polls.
const mockSteam = (t: TestContext, news: Partial<FakeSteam> = {}): FakeSteam => {
    const steam: FakeSteam = {
        rss: [patchPost],
        api: [patchPostInApi, articlePost],
        pages: [],
        ...news,
    };
    mockFetch(t, (url) => {
        if (url.startsWith('https://store.steampowered.com/feeds/')) {
            return steam.rss ? new Response(rssFeed(steam.rss)) : new Response('', { status: 503 });
        }
        if (url.startsWith('https://api.steampowered.com/')) {
            return steam.api
                ? Response.json({ appnews: { newsitems: steam.api } })
                : new Response('', { status: 503 });
        }
        steam.pages.push(url);
        return new Response('<html></html>');
    });
    return steam;
};

const titles = (sent: SentMessage[]): (string | undefined)[] =>
    sent.map(({ embed }) => embed?.toJSON().title);

describe('official news poll', () => {
    it('posts RSS posts with a patch notes thread, in both news modes', async (t) => {
        captureConsole(t);
        const [official, all] = [newGuild(), newGuild()];
        setNewsChannel(official, 'channel-1');
        setNewsChannel(all, 'channel-2');
        setNewsMode(all, 'all');
        const { client, sent } = createNewsClient([official, all], {
            'channel-1': {},
            'channel-2': {},
        });
        mockSteam(t);

        await pollOfficialNews(client);
        assert.deepEqual(
            sent.map(({ channelId }) => channelId),
            ['channel-1', 'channel-2'],
        );
        for (const { thread } of sent) {
            assert.deepEqual(thread, {
                name: 'Gameplay Update',
                messages: ['Intro', '[ General ]\n\n- Fixed a bug'],
            });
        }
        assert.equal(isPostSeen(official, 'steam-rss', patchPost.id), true);
    });

    it('builds the embed from the RSS post, with a fixed footer and the header image', async (t) => {
        captureConsole(t);
        const { client, sent } = setUpGuild();
        const steam = mockSteam(t);

        await pollOfficialNews(client);
        const embed = sent[0]?.embed?.toJSON();
        assert.equal(embed?.title, 'Gameplay Update');
        assert.equal(embed?.url, postUrl(patchPost.id));
        assert.equal(embed?.footer?.text, 'Steam announcement');
        assert.equal(embed?.timestamp, new Date(patchPost.date * 1000).toISOString());
        assert.equal(embed?.image?.url, 'https://cdn.example.com/header.png');
        assert.deepEqual(steam.pages, []);
    });

    it('marks the current posts as seen without posting on a server that used the News API', async (t) => {
        captureConsole(t);
        const { guild, client, sent } = setUpGuild();
        markPostSeen(guild, 'steam-api', patchPostInApi.gid);
        const steam = mockSteam(t);

        await pollOfficialNews(client);
        assert.deepEqual(sent, []);
        assert.equal(isPostSeen(guild, 'steam-rss', patchPost.id), true);

        steam.rss = [{ ...patchPost, id: '2002', title: 'Next Update' }, patchPost];
        await pollOfficialNews(client);
        assert.deepEqual(titles(sent), ['Next Update']);
    });

    it('marks the current posts as seen even where the bot is missing permissions', async (t) => {
        captureConsole(t);
        const guild = newGuild();
        setNewsChannel(guild, 'channel-1');
        markPostSeen(guild, 'steam-api', patchPostInApi.gid);
        mockSteam(t);

        const blocked = createNewsClient([guild], { 'channel-1': { permissions: 0n } });
        await pollOfficialNews(blocked.client);
        assert.equal(isPostSeen(guild, 'steam-rss', patchPost.id), true);
    });

    it('posts the current posts on a server with no seen posts, as after clear-seen', async (t) => {
        captureConsole(t);
        const { client, sent } = setUpGuild();
        mockSteam(t);

        await pollOfficialNews(client);
        assert.deepEqual(titles(sent), ['Gameplay Update']);
    });

    it('leaves servers without a news channel alone', async (t) => {
        captureConsole(t);
        const guild = newGuild();
        markPostSeen(guild, 'steam-api', patchPostInApi.gid);
        const { client, sent } = createNewsClient([guild]);
        mockSteam(t);

        await pollOfficialNews(client);
        assert.deepEqual(sent, []);
        assert.equal(isPostSeen(guild, 'steam-rss', patchPost.id), false);
    });
});

describe('third-party news poll', () => {
    it('posts articles without a thread, and leaves out official posts', async (t) => {
        captureConsole(t);
        const { guild, client, sent } = setUpGuild('all');
        mockSteam(t);

        await pollThirdPartyNews(client);
        assert.deepEqual(titles(sent), ['Deadlock tier list']);
        assert.equal(sent[0]?.thread, undefined);
        assert.equal(isPostSeen(guild, 'steam-api', articlePost.gid), true);
        assert.equal(isPostSeen(guild, 'steam-api', patchPostInApi.gid), false);
    });

    it('posts nothing in official mode', async (t) => {
        captureConsole(t);
        const { guild, client, sent } = setUpGuild('official');
        mockSteam(t);

        await pollThirdPartyNews(client);
        assert.deepEqual(sent, []);
        assert.equal(isPostSeen(guild, 'steam-api', articlePost.gid), false);
    });

    it('credits the author, and uses an image from the post before fetching the page', async (t) => {
        captureConsole(t);
        const { client, sent } = setUpGuild('all');
        const steam = mockSteam(t);

        await pollThirdPartyNews(client);
        const embed = sent[0]?.embed?.toJSON();
        assert.equal(embed?.url, articlePost.url);
        assert.equal(embed?.footer?.text, 'By A Website');
        assert.equal(embed?.image?.url, 'https://cdn.example.com/article.png');
        assert.deepEqual(steam.pages, []);
    });
});

describe('news polls', () => {
    it('log a failed fetch, and post normally on the next poll', async (t) => {
        const output = captureConsole(t);
        const { client, sent } = setUpGuild();
        const steam = mockSteam(t, { rss: null });

        await assert.doesNotReject(pollOfficialNews(client));
        assert.deepEqual(sent, []);
        assert.match(output.error[0] ?? '', /Official news poll failed/);

        steam.rss = [patchPost];
        await pollOfficialNews(client);
        assert.equal(sent.length, 1);
        assert.deepEqual(output.warn, []);
    });

    it('do not overlap themselves, but run alongside each other', { timeout: 5000 }, async (t) => {
        const output = captureConsole(t);
        const { client, sent } = setUpGuild('all');
        let release = (): void => {};
        const rssResponds = new Promise<void>((resolve) => (release = resolve));
        mockFetch(t, async (url) => {
            if (url.startsWith('https://api.steampowered.com/')) {
                return Response.json({ appnews: { newsitems: [articlePost] } });
            }
            await rssResponds;
            return new Response(rssFeed([patchPost]));
        });

        const first = pollOfficialNews(client);
        await pollOfficialNews(client);
        assert.match(
            output.warn[0] ?? '',
            /Official news poll skipped: the previous poll is still/,
        );

        await pollThirdPartyNews(client);
        assert.deepEqual(titles(sent), ['Deadlock tier list']);

        release();
        await first;
        assert.equal(output.warn.length, 1);
    });
});

describe('startNewsPollers', () => {
    it('polls both sources at startup, then official every 2 minutes and third-party every 15', async (t) => {
        captureConsole(t);
        const { client, sent } = setUpGuild('all');
        mockSteam(t);
        const schedule = t.mock.method(cron, 'schedule', () => undefined);

        await startNewsPollers(client);
        assert.deepEqual(titles(sent), ['Gameplay Update', 'Deadlock tier list']);
        assert.deepEqual(
            schedule.mock.calls.map((call) => call.arguments[0]),
            ['*/2 * * * *', '*/15 * * * *'],
        );
    });

    it('still polls third-party news when the RSS feed fails', async (t) => {
        captureConsole(t);
        const { client, sent } = setUpGuild('all');
        mockSteam(t, { rss: null });
        t.mock.method(cron, 'schedule', () => undefined);

        await startNewsPollers(client);
        assert.deepEqual(titles(sent), ['Deadlock tier list']);
    });

    it('still polls official news when the News API fails', async (t) => {
        captureConsole(t);
        const { client, sent } = setUpGuild('all');
        mockSteam(t, { api: null });
        t.mock.method(cron, 'schedule', () => undefined);

        await startNewsPollers(client);
        assert.deepEqual(titles(sent), ['Gameplay Update']);
    });
});
