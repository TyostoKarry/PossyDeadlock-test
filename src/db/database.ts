import { DatabaseSync } from 'node:sqlite';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { mkdirSync } from 'fs';
import { logger } from '../utils/logger.js';
import { migrations } from './migrations/index.js';
import type { Hero, HeroMatchup, HeroSynergy } from '../types/heroes.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const isDev = process.env.ENVIRONMENT === 'development';
// DB_PATH is only meant for tests, which set it to ':memory:'.
const dbPath =
    process.env.DB_PATH ?? join(__dirname, `../../data/database${isDev ? '.dev' : ''}.sqlite`);
export const backupFilePrefix = `database${isDev ? '.dev' : ''}-`;

mkdirSync(join(__dirname, '../../data'), { recursive: true });

const db = new DatabaseSync(dbPath);
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA busy_timeout = 5000');

export const runMigrations = (target: DatabaseSync, allMigrations: readonly string[]): void => {
    const currentVersion = (target.prepare('PRAGMA user_version').get() as { user_version: number })
        .user_version;

    // Migrations only go forward. After rolling the bot back, a database from the newer
    // version would otherwise be used with a schema this version doesn't know.
    if (currentVersion > allMigrations.length) {
        const message = `DB: database is at version ${currentVersion}, newer than this bot's ${allMigrations.length} migrations. Restore the backup taken before the update, or update the bot.`;
        logger.error(message);
        throw new Error(message);
    }

    for (const [i, migration] of allMigrations.slice(currentVersion).entries()) {
        const version = currentVersion + i + 1;
        target.exec('BEGIN');
        try {
            target.exec(migration);
            target.exec(`PRAGMA user_version = ${version}`);
            target.exec('COMMIT');
            logger.info(`DB: applied migration ${version}`);
        } catch (error) {
            target.exec('ROLLBACK');
            logger.error(
                `DB: migration ${version} failed, rolled back to version ${version - 1}`,
                error,
            );
            throw error;
        }
    }
};

// Where a news post came from. Each source has its own post IDs, so seen posts are tracked
// per source.
export type NewsSource = 'steam-api' | 'steam-rss';

// Removes a source's seen posts older than 30 days that are no longer in its feed. A post still
// in the feed keeps its row however old it is, otherwise it would be posted again.
export const pruneSeenPosts = (source: NewsSource, feedPostIds: readonly string[]): void => {
    if (feedPostIds.length === 0) return;
    db.prepare(
        `DELETE FROM seen_posts
         WHERE source = ?
           AND seen_at < datetime('now', '-30 days')
           AND post_id NOT IN (SELECT value FROM json_each(?))`,
    ).run(source, JSON.stringify(feedPostIds));
};

runMigrations(db, migrations);

export const runInTransaction = <T>(fn: () => T): T => {
    db.exec('BEGIN');
    try {
        const result = fn();
        db.exec('COMMIT');
        return result;
    } catch (error) {
        db.exec('ROLLBACK');
        throw error;
    }
};

export const getNewsChannel = (guildId: string): string | null => {
    const stmt = db.prepare('SELECT channel_id FROM config WHERE guild_id = ?');
    const row = stmt.get(guildId) as { channel_id: string } | undefined;
    return row?.channel_id ?? null;
};

export const setNewsChannel = (guildId: string, channelId: string): void => {
    db.prepare(
        `
        INSERT INTO config (guild_id, channel_id)
        VALUES (?, ?)
        ON CONFLICT(guild_id) DO UPDATE SET channel_id = excluded.channel_id
    `,
    ).run(guildId, channelId);
};

export const clearNewsChannel = (guildId: string): void => {
    db.prepare('UPDATE config SET channel_id = NULL WHERE guild_id = ?').run(guildId);
};

export const getNewsMode = (guildId: string): string => {
    const row = db.prepare('SELECT news_mode FROM config WHERE guild_id = ?').get(guildId) as
        { news_mode: string } | undefined;
    return row?.news_mode ?? 'official';
};

export const setNewsMode = (guildId: string, mode: string): void => {
    db.prepare(`UPDATE config SET news_mode = ? WHERE guild_id = ?`).run(mode, guildId);
};

export const getPingRole = (guildId: string): string | null => {
    const row = db.prepare('SELECT role_id FROM config WHERE guild_id = ?').get(guildId) as
        { role_id: string | null } | undefined;
    return row?.role_id ?? null;
};

export const setPingRole = (guildId: string, roleId: string | null): void => {
    db.prepare('UPDATE config SET role_id = ? WHERE guild_id = ?').run(roleId, guildId);
};

export const isPostSeen = (guildId: string, source: NewsSource, postId: string): boolean => {
    const row = db
        .prepare('SELECT 1 FROM seen_posts WHERE guild_id = ? AND source = ? AND post_id = ?')
        .get(guildId, source, postId);
    return row !== undefined;
};

export const hasSeenPosts = (guildId: string, source: NewsSource): boolean => {
    const row = db
        .prepare('SELECT 1 FROM seen_posts WHERE guild_id = ? AND source = ? LIMIT 1')
        .get(guildId, source);
    return row !== undefined;
};

export const markPostSeen = (guildId: string, source: NewsSource, postId: string): void => {
    db.prepare('INSERT OR IGNORE INTO seen_posts (guild_id, source, post_id) VALUES (?, ?, ?)').run(
        guildId,
        source,
        postId,
    );
};

// Tables refilled from the API every day, child tables first.
const REGENERATED_TABLES = ['hero_matchups', 'hero_synergies', 'heroes'] as const;

export const clearHeroData = (): void => {
    for (const table of REGENERATED_TABLES) db.exec(`DELETE FROM ${table}`);
};

// Writes a consistent copy with VACUUM INTO, then empties the regenerated tables in the copy
// so it only holds data that can't be rebuilt. Returns the path of the new backup.
export const backupDatabase = (backupDir: string): string => {
    mkdirSync(backupDir, { recursive: true });
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = join(backupDir, `${backupFilePrefix}${timestamp}.sqlite`);
    db.prepare('VACUUM INTO ?').run(backupPath);

    const backup = new DatabaseSync(backupPath);
    try {
        for (const table of REGENERATED_TABLES) backup.exec(`DELETE FROM ${table}`);
        backup.exec('VACUUM');
    } finally {
        backup.close();
    }
    return backupPath;
};

const upsertHeroStatement = db.prepare(
    `INSERT INTO heroes (id, name, image_url, hero_type, complexity, base_hp, hp_per_boon, move_speed, stamina, sprint_speed, win_rate, pick_rate, matches, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           image_url = excluded.image_url,
           hero_type = excluded.hero_type,
           complexity = excluded.complexity,
           base_hp = excluded.base_hp,
           hp_per_boon = excluded.hp_per_boon,
           move_speed = excluded.move_speed,
           stamina = excluded.stamina,
           sprint_speed = excluded.sprint_speed,
           win_rate = excluded.win_rate,
           pick_rate = excluded.pick_rate,
           matches = excluded.matches,
           updated_at = CURRENT_TIMESTAMP`,
);

export const upsertHero = (hero: Omit<Hero, 'updated_at'>): void => {
    upsertHeroStatement.run(
        hero.id,
        hero.name,
        hero.image_url,
        hero.hero_type,
        hero.complexity,
        hero.base_hp,
        hero.hp_per_boon,
        hero.move_speed,
        hero.stamina,
        hero.sprint_speed,
        hero.win_rate,
        hero.pick_rate,
        hero.matches,
    );
};

const upsertHeroMatchupStatement = db.prepare(
    `INSERT INTO hero_matchups (hero_id, enemy_id, win_rate, matches)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(hero_id, enemy_id) DO UPDATE SET
           win_rate = excluded.win_rate,
           matches = excluded.matches`,
);

export const upsertHeroMatchup = (
    heroId: number,
    enemyId: number,
    winRate: number,
    matches: number,
): void => {
    upsertHeroMatchupStatement.run(heroId, enemyId, winRate, matches);
};

const upsertHeroSynergyStatement = db.prepare(
    `INSERT INTO hero_synergies (hero_id, ally_id, win_rate, matches)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(hero_id, ally_id) DO UPDATE SET
           win_rate = excluded.win_rate,
           matches = excluded.matches`,
);

export const upsertHeroSynergy = (
    heroId: number,
    allyId: number,
    winRate: number,
    matches: number,
): void => {
    upsertHeroSynergyStatement.run(heroId, allyId, winRate, matches);
};

interface HeroCache {
    all: readonly Hero[];
    byId: ReadonlyMap<number, Hero>;
    byName: ReadonlyMap<string, Hero>;
    matchups: ReadonlyMap<number, readonly HeroMatchup[]>;
    synergies: ReadonlyMap<number, readonly HeroSynergy[]>;
}

const groupByHero = <T extends { hero_id: number }>(rows: T[]): Map<number, T[]> => {
    const grouped = new Map<number, T[]>();
    for (const row of rows) {
        const group = grouped.get(row.hero_id);
        if (group) group.push(row);
        else grouped.set(row.hero_id, [row]);
    }
    return grouped;
};

const loadHeroCache = (): HeroCache => {
    const all = db.prepare('SELECT * FROM heroes ORDER BY name ASC').all() as unknown as Hero[];
    const matchups = db
        .prepare('SELECT * FROM hero_matchups ORDER BY win_rate DESC')
        .all() as unknown as HeroMatchup[];
    const synergies = db
        .prepare('SELECT * FROM hero_synergies ORDER BY win_rate DESC')
        .all() as unknown as HeroSynergy[];

    return {
        all,
        byId: new Map(all.map((hero) => [hero.id, hero])),
        byName: new Map(all.map((hero) => [hero.name.toLowerCase(), hero])),
        matchups: groupByHero(matchups),
        synergies: groupByHero(synergies),
    };
};

// Hero data only changes on the daily refresh, so reads are served from memory.
let heroCache = loadHeroCache();

export const refreshHeroCache = (): void => {
    heroCache = loadHeroCache();
};

export const getAllHeroes = (): readonly Hero[] => heroCache.all;

export const getHeroById = (id: number): Hero | undefined => heroCache.byId.get(id);

export const getHeroByName = (name: string): Hero | undefined =>
    heroCache.byName.get(name.toLowerCase());

export const getHeroMatchups = (heroId: number): readonly HeroMatchup[] =>
    heroCache.matchups.get(heroId) ?? [];

export const getHeroSynergies = (heroId: number): readonly HeroSynergy[] =>
    heroCache.synergies.get(heroId) ?? [];

export const getRandomHero = (): Hero | undefined =>
    heroCache.all[Math.floor(Math.random() * heroCache.all.length)];

export const getSteamLink = (discordUserId: string): number | null => {
    const row = db
        .prepare('SELECT steam_account_id FROM steam_links WHERE discord_user_id = ?')
        .get(discordUserId) as { steam_account_id: number } | undefined;
    return row?.steam_account_id ?? null;
};

export const addSteamLink = (discordUserId: string, steamAccountId: number): void => {
    db.prepare('INSERT INTO steam_links (discord_user_id, steam_account_id) VALUES (?, ?)').run(
        discordUserId,
        steamAccountId,
    );
};

export const deleteSteamLink = (discordUserId: string): boolean =>
    Number(
        db.prepare('DELETE FROM steam_links WHERE discord_user_id = ?').run(discordUserId).changes,
    ) > 0;

export const getLinkedDiscordUserIds = (): string[] =>
    (
        db.prepare('SELECT discord_user_id FROM steam_links').all() as { discord_user_id: string }[]
    ).map((row) => row.discord_user_id);
