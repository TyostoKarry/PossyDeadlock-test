export interface RssPost {
    id: string;
    title: string;
    // HTML, as in Steam's feed.
    description: string;
    // Seconds, like the date in the News API.
    date: number;
    imageUrl?: string;
}

const escapeXml = (text: string): string =>
    text
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;');

export const postUrl = (id: string): string =>
    `https://store.steampowered.com/news/app/1422450/view/${id}`;

// A feed laid out like Steam's RSS feed for Deadlock.
export const rssFeed = (posts: RssPost[]): string => {
    const items = posts.map(
        ({ id, title, description, date, imageUrl }) => `<item>
            <title>${escapeXml(title)}</title>
            <description>${escapeXml(description)}</description>
            <pubDate>${new Date(date * 1000).toUTCString()}</pubDate>
            <guid isPermaLink="true">${postUrl(id)}</guid>
            ${imageUrl ? `<enclosure url="${imageUrl}" length="0" type="image/png" />` : ''}
        </item>`,
    );
    return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>1422450 RSS Feed</title>${items.join('')}</channel></rss>`;
};
