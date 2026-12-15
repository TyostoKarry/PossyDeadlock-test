import { ChatInputCommandInteraction } from 'discord.js';
import { getNewsMode } from '../../db/database.js';
import { fetchDeadlockNews } from '../../utils/steamApi.js';
import { logger } from '../../utils/logger.js';
import { getVisibilityFlags } from '../../utils/visibility.js';
import { fetchOfficialNews } from '../../utils/steamRss.js';
import { isThirdParty, officialToNewsPost, thirdPartyToNewsPost } from '../../jobs/newsSources.js';
import { buildNewsEmbed, type NewsPost } from '../../jobs/postNews.js';

// The newest official post, or in all mode the newest post including third-party articles.
const fetchNewestPost = async (guildId: string): Promise<NewsPost | undefined> => {
    const posts = (await fetchOfficialNews()).map(officialToNewsPost);
    if (getNewsMode(guildId) === 'all') {
        const thirdPartyPosts = (await fetchDeadlockNews()).filter(isThirdParty);
        posts.push(...thirdPartyPosts.map(thirdPartyToNewsPost));
    }
    return posts.toSorted((a, b) => b.date - a.date)[0];
};

export const handleLastPost = async (interaction: ChatInputCommandInteraction): Promise<void> => {
    await interaction.deferReply({ flags: getVisibilityFlags(interaction) });

    try {
        const post = await fetchNewestPost(interaction.guildId!);
        if (!post) {
            await interaction.editReply('No news posts found.');
            return;
        }

        const embed = await buildNewsEmbed(post);
        logger.info(`[${interaction.guildId}] ${interaction.user.tag} requested last news post`);
        await interaction.editReply({ embeds: [embed] });
    } catch (error) {
        logger.error('Failed to fetch last news post', error);
        await interaction.editReply('Failed to fetch the latest news post.');
    }
};
