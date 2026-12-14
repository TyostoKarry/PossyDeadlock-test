import { describe, it } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { PermissionFlagsBits, type Client } from 'discord.js';
import { isPostSeen, markPostSeen, setNewsChannel, setPingRole } from '../../src/db/database.js';
import { postNewsToGuilds, type NewsPost, type PostNewsOptions } from '../../src/jobs/postNews.js';
import { captureConsole } from '../helpers/console.js';
import { mockFetch } from '../helpers/fetch.js';
import { createNewsClient } from '../helpers/newsClient.js';

const patchPost: NewsPost = {
    id: 'patch-1',
    title: 'Gameplay Update',
    url: 'https://store.steampowered.com/news/app/1422450/view/1',
    contents: 'Intro\n[ General ]\n- Fixed a bug\n[ Heroes ]\n- Infernus: buffed',
    date: 1761998400,
    imageUrl: null,
    footer: 'Steam announcement',
};

// Each test uses its own server IDs, since the database is shared within this file.
let nextId = 0;
const newGuild = (): string => `guild-${++nextId}`;

// Serves the posts' pages, and returns the URLs that get fetched.
const mockPages = (
    t: TestContext,
    ogImage: string | null = 'https://cdn.example.com/og.png',
): string[] => {
    const pages: string[] = [];
    mockFetch(t, (url) => {
        pages.push(url);
        return new Response(
            ogImage ? `<meta property="og:image" content="${ogImage}">` : '<html></html>',
        );
    });
    return pages;
};

// Posts to every server the client is in, with threads, unless the options say otherwise.
const post = (
    client: Client<true>,
    posts: NewsPost[],
    options: Partial<PostNewsOptions> = {},
): Promise<void> =>
    postNewsToGuilds(client, posts, {
        source: 'steam-rss',
        guildIds: client.guilds.cache.keys(),
        withThread: true,
        ...options,
    });

describe('postNewsToGuilds', () => {
    it('posts new official posts to every server with a news channel', async (t) => {
        captureConsole(t);
        const [a, b, unset] = [newGuild(), newGuild(), newGuild()];
        setNewsChannel(a, 'channel-a');
        setNewsChannel(b, 'channel-b');
        const { client, sent } = createNewsClient([a, b, unset], {
            'channel-a': {},
            'channel-b': {},
        });
        mockPages(t);

        await post(client, [patchPost]);
        assert.deepEqual(
            sent.map(({ channelId }) => channelId),
            ['channel-a', 'channel-b'],
        );
        assert.equal(isPostSeen(a, 'steam-rss', patchPost.id), true);
        assert.equal(isPostSeen(b, 'steam-rss', patchPost.id), true);
        assert.equal(isPostSeen(unset, 'steam-rss', patchPost.id), false);
    });

    it('does not post the same post twice', async (t) => {
        captureConsole(t);
        const guild = newGuild();
        setNewsChannel(guild, 'channel-1');
        const { client, sent } = createNewsClient([guild], { 'channel-1': {} });
        mockPages(t);

        await post(client, [patchPost]);
        await post(client, [patchPost]);
        assert.equal(sent.length, 1);
    });

    it('builds the embed from the post', async (t) => {
        captureConsole(t);
        const guild = newGuild();
        setNewsChannel(guild, 'channel-1');
        const { client, sent } = createNewsClient([guild], { 'channel-1': {} });
        mockPages(t);

        await post(client, [patchPost]);
        const embed = sent[0]?.embed?.toJSON();
        assert.ok(embed);
        assert.equal(embed.title, 'Gameplay Update');
        assert.equal(embed.url, patchPost.url);
        assert.equal(embed.footer?.text, 'Steam announcement');
        assert.equal(embed.timestamp, new Date(patchPost.date * 1000).toISOString());
        assert.ok(embed.description?.startsWith('Intro'));
        assert.ok(embed.description?.endsWith('...'));
        assert.equal(embed.image?.url, 'https://cdn.example.com/og.png');
    });

    it('shortens the description to 300 characters', async (t) => {
        captureConsole(t);
        const guild = newGuild();
        setNewsChannel(guild, 'channel-1');
        const { client, sent } = createNewsClient([guild], { 'channel-1': {} });
        mockPages(t);

        await post(client, [{ ...patchPost, contents: 'x'.repeat(1000) }]);
        assert.equal(sent[0]?.embed?.toJSON().description, `${'x'.repeat(300)}...`);
    });

    it('uses an image from the post before fetching the page', async (t) => {
        captureConsole(t);
        const guild = newGuild();
        setNewsChannel(guild, 'channel-1');
        const { client, sent } = createNewsClient([guild], { 'channel-1': {} });
        const pages = mockPages(t);

        await post(client, [{ ...patchPost, imageUrl: 'https://cdn.example.com/header.png' }]);
        assert.equal(sent[0]?.embed?.toJSON().image?.url, 'https://cdn.example.com/header.png');
        assert.deepEqual(pages, []);
    });

    it('posts without an image when neither the post nor the page has one', async (t) => {
        captureConsole(t);
        const guild = newGuild();
        setNewsChannel(guild, 'channel-1');
        const { client, sent } = createNewsClient([guild], { 'channel-1': {} });
        mockPages(t, null);

        await post(client, [patchPost]);
        assert.equal(sent[0]?.embed?.toJSON().image, undefined);
    });

    it("fetches a post's page once, however many servers get it", async (t) => {
        captureConsole(t);
        const [a, b] = [newGuild(), newGuild()];
        setNewsChannel(a, 'channel-a');
        setNewsChannel(b, 'channel-b');
        const { client, sent } = createNewsClient([a, b], { 'channel-a': {}, 'channel-b': {} });
        const pages = mockPages(t);

        await post(client, [patchPost]);
        assert.equal(sent.length, 2);
        assert.deepEqual(pages, [patchPost.url]);
    });

    it('posts the full patch notes in a thread, one message per section', async (t) => {
        captureConsole(t);
        const guild = newGuild();
        setNewsChannel(guild, 'channel-1');
        const { client, sent } = createNewsClient([guild], { 'channel-1': {} });
        mockPages(t);

        await post(client, [patchPost]);
        assert.deepEqual(sent[0]?.thread, {
            name: 'Gameplay Update',
            messages: ['Intro', '[ General ]\n\n- Fixed a bug', '[ Heroes ]\n\n- Infernus: buffed'],
        });
    });

    it('posts to an announcement channel and publishes the post, with the patch notes thread', async (t) => {
        captureConsole(t);
        const guild = newGuild();
        setNewsChannel(guild, 'channel-1');
        const { client, sent } = createNewsClient([guild], {
            'channel-1': { announcement: true },
        });
        mockPages(t);

        await post(client, [patchPost]);
        assert.equal(sent.length, 1);
        assert.equal(sent[0]?.published, true);
        assert.equal(sent[0]?.thread?.name, 'Gameplay Update');
    });

    it('does not publish posts in text channels', async (t) => {
        captureConsole(t);
        const guild = newGuild();
        setNewsChannel(guild, 'channel-1');
        const { client, sent } = createNewsClient([guild], { 'channel-1': {} });
        mockPages(t);

        await post(client, [patchPost]);
        assert.equal(sent[0]?.published, false);
    });

    it('warns when publishing fails, and still creates the thread', async (t) => {
        const output = captureConsole(t);
        const guild = newGuild();
        setNewsChannel(guild, 'channel-1');
        const { client, sent } = createNewsClient([guild], {
            'channel-1': { announcement: true, failPublish: true },
        });
        mockPages(t);

        await post(client, [patchPost]);
        assert.equal(sent[0]?.published, false);
        assert.equal(sent[0]?.thread?.name, 'Gameplay Update');
        assert.match(
            output.warn[0] ?? '',
            /Could not publish: "Gameplay Update" \[patch-1\]: RateLimitError\[\/channels\/:id\/messages\/:id\/crosspost\]/,
        );
        assert.deepEqual(output.error, []);
    });

    it('cuts thread names to 100 characters', async (t) => {
        captureConsole(t);
        const guild = newGuild();
        setNewsChannel(guild, 'channel-1');
        const { client, sent } = createNewsClient([guild], { 'channel-1': {} });
        mockPages(t);

        await post(client, [{ ...patchPost, title: 'T'.repeat(150) }]);
        assert.equal(sent[0]?.thread?.name, 'T'.repeat(100));
    });

    it('pings the ping role when one is set', async (t) => {
        captureConsole(t);
        const [withRole, withoutRole] = [newGuild(), newGuild()];
        setNewsChannel(withRole, 'channel-1');
        setNewsChannel(withoutRole, 'channel-2');
        setPingRole(withRole, 'role-1');
        const { client, sent } = createNewsClient([withRole, withoutRole], {
            'channel-1': {},
            'channel-2': {},
        });
        mockPages(t);

        await post(client, [patchPost]);
        assert.equal(sent[0]?.content, '<@&role-1>');
        assert.equal(sent[1]?.content, undefined);
    });

    it('pings @everyone as plain text when the ping role is @everyone', async (t) => {
        captureConsole(t);
        const guild = newGuild();
        setNewsChannel(guild, 'channel-1');
        setPingRole(guild, guild);
        const { client, sent } = createNewsClient([guild], { 'channel-1': {} });
        mockPages(t);

        await post(client, [patchPost]);
        assert.equal(sent[0]?.content, '@everyone');
    });

    it('fetches the channel when it is not cached', async (t) => {
        captureConsole(t);
        const guild = newGuild();
        setNewsChannel(guild, 'channel-1');
        const { client, sent } = createNewsClient([guild], { 'channel-1': { uncached: true } });
        mockPages(t);

        await post(client, [patchPost]);
        assert.equal(sent.length, 1);
    });

    it('skips servers whose news channel is not a text channel or no longer exists', async (t) => {
        captureConsole(t);
        const [voice, deleted] = [newGuild(), newGuild()];
        setNewsChannel(voice, 'voice-channel');
        setNewsChannel(deleted, 'deleted-channel');
        const { client, sent } = createNewsClient([voice, deleted], {
            'voice-channel': { text: false },
        });
        mockPages(t);

        await post(client, [patchPost]);
        assert.deepEqual(sent, []);
        assert.equal(isPostSeen(voice, 'steam-rss', patchPost.id), false);
    });

    it('keeps posting to other servers when one server fails', async (t) => {
        captureConsole(t);
        const [broken, working] = [newGuild(), newGuild()];
        setNewsChannel(broken, 'deleted-channel');
        setNewsChannel(working, 'channel-1');
        const { client, sent } = createNewsClient([broken, working], { 'channel-1': {} });
        mockPages(t);

        await post(client, [patchPost]);
        assert.deepEqual(
            sent.map(({ channelId }) => channelId),
            ['channel-1'],
        );
        assert.equal(isPostSeen(broken, 'steam-rss', patchPost.id), false);
        assert.equal(isPostSeen(working, 'steam-rss', patchPost.id), true);
    });

    it('posts to every server when there are more servers than it posts to at once', async (t) => {
        captureConsole(t);
        const guilds = Array.from({ length: 12 }, () => newGuild());
        guilds.forEach((guild, i) => setNewsChannel(guild, `channel-${i}`));
        const { client, sent } = createNewsClient(
            guilds,
            Object.fromEntries(guilds.map((_, i) => [`channel-${i}`, {}])),
        );
        mockPages(t);

        await post(client, [patchPost]);
        assert.equal(sent.length, 12);
    });

    it('warns about a news channel that can not be fetched', async (t) => {
        const output = captureConsole(t);
        const guild = newGuild();
        setNewsChannel(guild, 'deleted-channel');
        const { client } = createNewsClient([guild]);
        mockPages(t);

        await post(client, [patchPost]);
        assert.match(
            output.warn[0] ?? '',
            /Could not fetch news channel deleted-channel: Unknown Channel/,
        );
        assert.deepEqual(output.error, []);
    });

    it('skips a server where the bot is missing permissions, without marking posts seen', async (t) => {
        const output = captureConsole(t);
        const [blocked, working] = [newGuild(), newGuild()];
        setNewsChannel(blocked, 'channel-1');
        setNewsChannel(working, 'channel-2');
        const { client, sent } = createNewsClient([blocked, working], {
            'channel-1': {
                permissions: PermissionFlagsBits.ViewChannel | PermissionFlagsBits.SendMessages,
            },
            'channel-2': {},
        });
        mockPages(t);

        await post(client, [patchPost]);
        assert.deepEqual(
            sent.map(({ channelId }) => channelId),
            ['channel-2'],
        );
        assert.equal(isPostSeen(blocked, 'steam-rss', patchPost.id), false);
        assert.match(
            output.warn[0] ?? '',
            /Missing permissions in news channel channel-1: Embed Links, Create Public Threads, Send Messages in Threads/,
        );
    });

    it('posts what it skipped once the permissions are fixed', async (t) => {
        captureConsole(t);
        const guild = newGuild();
        setNewsChannel(guild, 'channel-1');
        mockPages(t);

        await post(createNewsClient([guild], { 'channel-1': { permissions: 0n } }).client, [
            patchPost,
        ]);
        const { client, sent } = createNewsClient([guild], { 'channel-1': {} });
        await post(client, [patchPost]);
        assert.deepEqual(
            sent.map(({ channelId }) => channelId),
            ['channel-1'],
        );
    });

    it('marks a post seen even when sending fails, and carries on', async (t) => {
        const output = captureConsole(t);
        const [failing, working] = [newGuild(), newGuild()];
        setNewsChannel(failing, 'channel-1');
        setNewsChannel(working, 'channel-2');
        const { client, sent } = createNewsClient([failing, working], {
            'channel-1': { failSend: true },
            'channel-2': {},
        });
        mockPages(t);

        await post(client, [patchPost]);
        assert.equal(isPostSeen(failing, 'steam-rss', patchPost.id), true);
        assert.deepEqual(
            sent.map(({ channelId }) => channelId),
            ['channel-2'],
        );
        assert.match(output.error[0] ?? '', /Failed to post: "Gameplay Update"/);
    });

    it('posts oldest first, whatever order the feed is in', async (t) => {
        captureConsole(t);
        const guild = newGuild();
        setNewsChannel(guild, 'channel-1');
        const { client, sent } = createNewsClient([guild], { 'channel-1': {} });
        mockPages(t);
        const dated = (title: string, date: number): NewsPost => ({
            ...patchPost,
            id: title,
            title,
            date,
        });

        await post(client, [dated('Newest', 300), dated('Oldest', 100), dated('Middle', 200)]);
        assert.deepEqual(
            sent.map(({ embed }) => embed?.toJSON().title),
            ['Oldest', 'Middle', 'Newest'],
        );
    });

    it('only posts to the given servers', async (t) => {
        captureConsole(t);
        const [given, other] = [newGuild(), newGuild()];
        setNewsChannel(given, 'channel-1');
        setNewsChannel(other, 'channel-2');
        const { client, sent } = createNewsClient([given, other], {
            'channel-1': {},
            'channel-2': {},
        });
        mockPages(t);

        await post(client, [patchPost], { guildIds: [given] });
        assert.deepEqual(
            sent.map(({ channelId }) => channelId),
            ['channel-1'],
        );
        assert.equal(isPostSeen(other, 'steam-rss', patchPost.id), false);
    });

    it('tracks seen posts under the given source only', async (t) => {
        captureConsole(t);
        const guild = newGuild();
        setNewsChannel(guild, 'channel-1');
        markPostSeen(guild, 'steam-api', patchPost.id);
        const { client, sent } = createNewsClient([guild], { 'channel-1': {} });
        mockPages(t);

        await post(client, [patchPost], { source: 'steam-rss' });
        assert.equal(sent.length, 1);
        assert.equal(isPostSeen(guild, 'steam-rss', patchPost.id), true);
    });

    it('creates no thread when threads are off', async (t) => {
        captureConsole(t);
        const guild = newGuild();
        setNewsChannel(guild, 'channel-1');
        const { client, sent } = createNewsClient([guild], { 'channel-1': {} });
        mockPages(t);

        await post(client, [patchPost], { withThread: false });
        assert.equal(sent.length, 1);
        assert.equal(sent[0]?.thread, undefined);
    });
});
