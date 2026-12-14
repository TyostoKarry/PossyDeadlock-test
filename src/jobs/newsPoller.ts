import cron from 'node-cron';
import type { Client } from 'discord.js';
import { fetchDeadlockNews, OFFICIAL_FEED, type SteamNewsPost } from '../utils/steamApi.js';
import {
    getNewsChannel,
    getNewsMode,
    hasSeenPosts,
    markPostSeen,
    pruneSeenPosts,
    runInTransaction,
} from '../db/database.js';
import { logger } from '../utils/logger.js';
import { extractNewsImageUrl } from '../utils/formatUtils.js';
import { postNewsToGuilds, type NewsPost } from './postNews.js';
import { fetchOfficialNews, type OfficialNewsPost } from '../utils/steamRss.js';

type Poll = (client: Client<true>) => Promise<void>;

// Wraps a poll so that it logs its errors instead of throwing them, and never overlaps itself.
// A poll that starts before the previous one has finished is skipped, instead of posting the
// same posts to the servers the first hasn't reached yet.
const createPoll = (name: string, run: Poll): Poll => {
    let polling = false;

    return async (client) => {
        if (polling) {
            logger.warn(`${name} poll skipped: the previous poll is still running`);
            return;
        }
        polling = true;

        try {
            await run(client);
        } catch (error) {
            logger.error(`${name} poll failed`, error);
        } finally {
            polling = false;
        }
    };
};

const officialToNewsPost = (post: OfficialNewsPost): NewsPost => ({
    ...post,
    footer: 'Steam announcement',
});

const thirdPartyToNewsPost = (post: SteamNewsPost): NewsPost => ({
    id: post.gid,
    title: post.title,
    url: post.url,
    contents: post.contents,
    date: post.date,
    imageUrl: extractNewsImageUrl(post.contents),
    footer: `By ${post.author}`,
});

// Official posts used to come from the News API, under other IDs. A server that has only seen
// posts from there has already got the current official posts, so they're marked as seen. A
// server with no seen posts at all is left alone, so clear-seen still posts everything again.
const skipPostsFromBeforeRss = (guildId: string, posts: OfficialNewsPost[]): void => {
    if (!getNewsChannel(guildId)) return;
    if (hasSeenPosts(guildId, 'steam-rss') || !hasSeenPosts(guildId, 'steam-api')) return;

    runInTransaction(() => {
        for (const post of posts) markPostSeen(guildId, 'steam-rss', post.id);
    });
    logger.info(`[${guildId}] First RSS poll: marked ${posts.length} official post(s) as seen`);
};

export const pollOfficialNews = createPoll('Official news', async (client) => {
    const posts = await fetchOfficialNews();
    const guildIds = [...client.guilds.cache.keys()];

    for (const guildId of guildIds) skipPostsFromBeforeRss(guildId, posts);
    pruneSeenPosts(
        'steam-rss',
        posts.map((post) => post.id),
    );

    await postNewsToGuilds(client, posts.map(officialToNewsPost), {
        source: 'steam-rss',
        guildIds,
        withThread: true,
    });
});

export const pollThirdPartyNews = createPoll('Third-party news', async (client) => {
    const posts = await fetchDeadlockNews();
    pruneSeenPosts(
        'steam-api',
        posts.map((post) => post.gid),
    );

    const thirdParty = posts.filter((post) => post.feedname !== OFFICIAL_FEED);
    const guildIds = [...client.guilds.cache.keys()];

    await postNewsToGuilds(client, thirdParty.map(thirdPartyToNewsPost), {
        source: 'steam-api',
        guildIds: guildIds.filter((guildId) => getNewsMode(guildId) === 'all'),
        withThread: false,
    });
});

export const startNewsPollers = async (client: Client<true>): Promise<void> => {
    logger.info('News pollers started: official every 2 minutes, third-party every 15 minutes');
    cron.schedule('*/2 * * * *', () => void pollOfficialNews(client));
    cron.schedule('*/15 * * * *', () => void pollThirdPartyNews(client));

    // Official first: the third-party poll marks News API posts as seen, which would make a
    // server look like it was using the bot before RSS.
    await pollOfficialNews(client);
    await pollThirdPartyNews(client);
};
