import { XMLParser } from 'fast-xml-parser';
import z from 'zod';
import { htmlToText } from './formatUtils.js';

// Official posts only, cached for 2 minutes, unlike the News API's hour.
const STEAM_RSS_URL = 'https://store.steampowered.com/feeds/news/app/1422450/';
const REQUEST_TIMEOUT_MS = 15_000;

export interface OfficialNewsPost {
    id: string;
    title: string;
    url: string;
    contents: string;
    date: number;
    imageUrl: string | null;
}

const RssItemSchema = z.object({
    title: z.string(),
    description: z.string(),
    pubDate: z.coerce.date(),
    guid: z.string().regex(/\/view\/\d+$/),
    enclosure: z.object({ '@_url': z.string() }).optional(),
});

const RssFeedSchema = z.object({
    rss: z.object({
        channel: z.object({ item: z.array(RssItemSchema).default([]) }),
    }),
});

const parser = new XMLParser({
    // Keeps guid a plain string. The enclosure's url attribute is still read.
    ignoreAttributes: ['isPermaLink'],
    parseTagValue: false,
    isArray: (name): boolean => name === 'item',
});

export const fetchOfficialNews = async (): Promise<OfficialNewsPost[]> => {
    const response = await fetch(STEAM_RSS_URL, {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`Steam RSS error: ${response.status}`);

    const feed = RssFeedSchema.parse(parser.parse(await response.text()));
    return feed.rss.channel.item.map((item) => ({
        // The event ID at the end of the post's URL. It differs from the News API's gid.
        id: item.guid.slice(item.guid.lastIndexOf('/') + 1),
        title: item.title,
        url: item.guid,
        contents: htmlToText(item.description),
        date: Math.floor(item.pubDate.getTime() / 1000),
        imageUrl: item.enclosure?.['@_url'] ?? null,
    }));
};
