import cron from 'node-cron';
import type { Client } from 'discord.js';
import { fetchDeadlockNews, OFFICIAL_FEED, type SteamNewsPost } from '../utils/steamApi.js';
import { getNewsMode, pruneSeenPosts } from '../db/database.js';
import { logger } from '../utils/logger.js';
import { extractNewsImageUrl } from '../utils/formatUtils.js';
import { postNewsToGuilds, type NewsPost } from './postNews.js';

const toNewsPost = (post: SteamNewsPost): NewsPost => ({
    id: post.gid,
    title: post.title,
    url: post.url,
    contents: post.contents,
    date: post.date,
    imageUrl: extractNewsImageUrl(post.contents),
    footer: `By ${post.author}`,
});

// Set while a poll runs. A poll that starts before the previous one has finished is
// skipped, instead of posting the same posts to the servers the first hasn't reached yet.
let polling = false;

export const poll = async (client: Client<true>): Promise<void> => {
    if (polling) {
        logger.warn('News poll skipped: the previous poll is still running');
        return;
    }
    polling = true;

    try {
        const posts = await fetchDeadlockNews();
        pruneSeenPosts(
            'steam-api',
            posts.map((post) => post.gid),
        );

        const official = posts.filter((post) => post.feedname === OFFICIAL_FEED);
        const thirdParty = posts.filter((post) => post.feedname !== OFFICIAL_FEED);
        const guildIds = [...client.guilds.cache.keys()];

        await postNewsToGuilds(client, official.map(toNewsPost), {
            source: 'steam-api',
            guildIds,
            withThread: true,
        });

        await postNewsToGuilds(client, thirdParty.map(toNewsPost), {
            source: 'steam-api',
            guildIds: guildIds.filter((guildId) => getNewsMode(guildId) === 'all'),
            withThread: false,
        });
    } catch (error) {
        logger.error('News poller failed', error);
    } finally {
        polling = false;
    }
};

export const startNewsPoller = (client: Client<true>): void => {
    logger.info('News poller started, running every 5 minutes');
    poll(client); // Initial run on startup
    cron.schedule('*/5 * * * *', () => void poll(client)); // Schedule every 5 minutes
};
