import { extractNewsImageUrl } from '../utils/formatUtils.js';
import { OFFICIAL_FEED, type SteamNewsPost } from '../utils/steamApi.js';
import type { OfficialNewsPost } from '../utils/steamRss.js';
import type { NewsPost } from './postNews.js';

export const officialToNewsPost = (post: OfficialNewsPost): NewsPost => ({
    ...post,
    footer: 'Steam announcement',
});

// Third-party articles come from the News API, which also has the official posts.
export const isThirdParty = (post: SteamNewsPost): boolean => post.feedname !== OFFICIAL_FEED;

export const thirdPartyToNewsPost = (post: SteamNewsPost): NewsPost => ({
    id: post.gid,
    title: post.title,
    url: post.url,
    contents: post.contents,
    date: post.date,
    imageUrl: extractNewsImageUrl(post.contents),
    footer: `By ${post.author}`,
});
