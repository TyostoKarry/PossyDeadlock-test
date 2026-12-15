import { EmbedBuilder, NewsChannel, type Client } from 'discord.js';
import {
    isNewsPostChannel,
    missingNewsPermissions,
    type NewsPostChannel,
} from '../utils/newsPermissions.js';
import { logger } from '../utils/logger.js';
import {
    encodePostUrl,
    fetchNewsOgImageUrl,
    pingRoleMention,
    splitIntoSections,
    stripHtml,
} from '../utils/formatUtils.js';
import {
    getNewsChannel,
    getPingRole,
    isPostSeen,
    markPostSeen,
    type NewsSource,
} from '../db/database.js';
import { forEachLimit } from '../utils/forEachLimit.js';

// Each server being posted to adds about 1 request per second, against Discord's limit of 50.
const MAX_PARALLEL_GUILDS = 10;

// A news post from any source, ready to be posted.
export interface NewsPost {
    id: string;
    title: string;
    url: string;
    contents: string;
    date: number;
    // Without one, the image comes from the post's page.
    imageUrl: string | null;
    footer: string;
}

export interface PostNewsOptions {
    // Where the posts come from. Seen posts are tracked separately for each source.
    source: NewsSource;
    // The server to post to. Those without a news channel are skipped.
    guildIds: Iterable<string>;
    // Whether each post gets a thread with its full text.
    withThread: boolean;
}

const fetchNewsChannel = async (
    client: Client<true>,
    guildId: string,
    channelID: string,
): Promise<NewsPostChannel | null> => {
    try {
        const channel =
            client.channels.cache.get(channelID) ?? (await client.channels.fetch(channelID));
        return isNewsPostChannel(channel) ? channel : null;
    } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        logger.warn(`[${guildId}] Could not fetch news channel ${channelID}: ${reason}`);
        return null;
    }
};

export const buildNewsEmbed = async (post: NewsPost): Promise<EmbedBuilder> => {
    const description = stripHtml(post.contents).slice(0, 300);
    const embed = new EmbedBuilder()
        .setTitle(post.title)
        .setDescription(description + '...')
        .setFooter({ text: post.footer })
        .setTimestamp(post.date * 1000)
        .setColor(0x00b4d8);

    const url = encodePostUrl(post.url);
    if (url) embed.setURL(url);

    const imageUrl = post.imageUrl ?? (url ? await fetchNewsOgImageUrl(url) : null);
    if (imageUrl) embed.setImage(imageUrl);

    return embed;
};

type NewsEmbeds = Map<string, Promise<EmbedBuilder>>;

const getNewsEmbed = (embeds: NewsEmbeds, post: NewsPost): Promise<EmbedBuilder> => {
    let embed = embeds.get(post.id);
    if (!embed) {
        embed = buildNewsEmbed(post);
        embeds.set(post.id, embed);
    }
    return embed;
};

const postNewsToGuild = async (
    client: Client<true>,
    guildId: string,
    posts: NewsPost[],
    embeds: NewsEmbeds,
    { source, withThread }: PostNewsOptions,
): Promise<void> => {
    const channelID = getNewsChannel(guildId);
    if (!channelID) return;

    const channel = await fetchNewsChannel(client, guildId, channelID);
    if (!channel) return;

    const missingPermissions = missingNewsPermissions(channel);
    if (missingPermissions.length > 0) {
        logger.warn(
            `[${guildId}] Missing permissions in news channel ${channelID}: ${missingPermissions.join(', ')}`,
        );
        return;
    }

    const roleId = getPingRole(guildId);

    for (const post of posts) {
        if (isPostSeen(guildId, source, post.id)) continue;

        logger.info(`[${guildId}] Attempting to post: "${post.title}" [${post.id}]`);
        markPostSeen(guildId, source, post.id); // mark first so failed sends don't retry forever

        const embed = await getNewsEmbed(embeds, post);

        try {
            const message = await channel.send({
                ...(roleId ? { content: pingRoleMention(roleId, guildId) } : {}),
                embeds: [embed],
            });
            logger.info(`[${guildId}] Posted: "${post.title}" [${post.id}]`);

            // Publishing sends the post on to the servers following an announcement channel.
            if (channel instanceof NewsChannel) {
                try {
                    await message.crosspost();
                    logger.info(`[${guildId}] Published: "${post.title}" [${post.id}]`);
                } catch (error) {
                    const reason =
                        error instanceof Error ? error.message || error.name : String(error);
                    logger.warn(
                        `[${guildId}] Could not publish: "${post.title}" [${post.id}]: ${reason}`,
                    );
                }
            }

            if (withThread) {
                const sections = splitIntoSections(post.contents);
                const thread = await message.startThread({
                    name: post.title.slice(0, 100),
                    autoArchiveDuration: 1440, // 24 hours
                });

                for (const section of sections) {
                    await thread.send(section);
                }

                logger.info(
                    `[${guildId}] Created thread for: "${post.title}" with ${sections.length} section(s)`,
                );
            }
        } catch (error) {
            logger.error(`[${guildId}] Failed to post: "${post.title}" [${post.id}]`, error);
        }
    }
};

// Posts the news each server hasn't seen yet to its news channel, oldest first.
export const postNewsToGuilds = async (
    client: Client<true>,
    posts: NewsPost[],
    options: PostNewsOptions,
): Promise<void> => {
    // Steam's feeds are newest first, which would post a backlog in reverse order.
    const oldestFirst = posts.toSorted((a, b) => a.date - b.date);
    const embeds: NewsEmbeds = new Map();

    // Each server on its own, so one server's error doesn't stop news for the rest.
    await forEachLimit(options.guildIds, MAX_PARALLEL_GUILDS, async (guildId) => {
        try {
            await postNewsToGuild(client, guildId, oldestFirst, embeds, options);
        } catch (error) {
            logger.error(`[${guildId}] Failed to post news`, error);
        }
    });
};
