# Development

## Prerequisites

- Node.js >= 24.22.1
- npm >= 11.10.0

If you use [nvm](https://github.com/nvm-sh/nvm), run `nvm use` in the project root to automatically use the correct version.

## Create a Dev Bot

It is recommended to use a separate Discord application for development so you don't accidentally affect the production bot.

### 1. Create a Discord Application

1. Go to the [Discord Developer Portal](https://discord.com/developers/applications)
2. Create a new application
3. Optionally, go to **Bot** to set a custom icon and banner

### 2. Invite the Bot

Go to **OAuth2 → URL Generator** and select the following:

**Scopes:**
- `bot`
- `applications.commands`

**Bot Permissions:**
- `Send Messages`
- `Embed Links`
- `View Channel`
- `Read Message History`
- `Create Public Threads`
- `Send Messages in Threads`

Use the generated URL to invite the bot to your server.

## Environment Setup

Copy `.env.example` to `.env.dev` and fill in your dev bot values:

```bash
cp .env.example .env.dev
```

```env
DISCORD_TOKEN=your_dev_bot_token_here
CLIENT_ID=your_dev_bot_client_id_here
ENVIRONMENT=development
```

- **DISCORD_TOKEN** — [Discord Developer Portal](https://discord.com/developers/applications) → Your App → **Bot** → Token → Reset Token
- **CLIENT_ID** — [Discord Developer Portal](https://discord.com/developers/applications) → Your App → **General Information** → Application ID
- **ENVIRONMENT** — controls which database file is used. Set to `development` to use `database.dev.sqlite`, keeping dev data separate from production.

`PM2_APP_NAME` is only read by `ecosystem.config.cjs` when running with pm2, so `.env.dev` doesn't need it.

## Install Dependencies

```bash
npm ci
```

## Register Slash Commands

Register commands on your dev bot:

```bash
npm run deploy:dev
```

`deploy:dev` runs the TypeScript source with tsx. `npm run deploy` (production `.env`) runs the built `dist/deploy.js` instead, because that's what the release bundle has, so in a checkout it needs `npm run build` first.

## Running Locally

```bash
npm run dev
```

This uses `tsx` to run TypeScript directly without compiling, and reads from `.env.dev`.

## Scripts

| Script | Description |
|---|---|
| `npm run dev` | Run in development mode with tsx using `.env.dev` |
| `npm run build` | Compile TypeScript to `dist/` |
| `npm run start` | Run compiled production build using `.env` |
| `npm run deploy` | Register slash commands using production `.env`, from the built `dist/` (run `npm run build` first) |
| `npm run deploy:dev` | Register slash commands using `.env.dev` |
| `npm run lint` | Check code with ESLint |
| `npm run lint:fix` | Fix ESLint issues that can be fixed automatically |
| `npm run format` | Check formatting with Prettier |
| `npm run format:fix` | Format code with Prettier |
| `npm run typecheck` | Type-check `src/`, `test/` and `scripts/` without compiling |
| `npm test` | Run the tests |
| `npm run test:coverage` | Run the tests and print a coverage report |
| `npm run clear-seen` | Clear seen posts from production DB |
| `npm run clear-seen:dev` | Clear seen posts from dev DB |
| `npm run backup` | Back up the production DB to `data/backups/manual/` (safe while the bot is running) |
| `npm run backup:dev` | Back up the dev DB to `data/backups/manual/` |

## Project Structure

```
src/
  commands/
    help/
      index.ts        — /help command registration, routing, and topic select menu
      deadlockApi.ts  — Deadlock API topic embed
      general.ts      — General topic embed (default)
      heroes.ts       — Heroes topic embed
      news.ts         — News topic embed
      steam.ts        — Steam topic embed
    heroes/
      index.ts        — /heroes command registration, routing, autocomplete, and button handling
      list.ts         — list subcommand (sorting and pagination)
      matchup.ts      — matchup subcommand
      random.ts       — random subcommand
      stats.ts        — stats subcommand
    news/
      index.ts        — /news command registration and routing
      setChannel.ts   — set-channel subcommand
      setMode.ts      — set-mode subcommand
      setPingRole.ts  — set-ping-role subcommand
      config.ts       — config subcommand
      lastPost.ts     — last-post subcommand
    steam/
      index.ts        — /steam command registration and routing
      link.ts         — link subcommand
      unlink.ts       — unlink subcommand
      show.ts         — show subcommand
      listLinked.ts   — list-linked subcommand
    index.ts          — list of every command, used by index.ts and deploy.ts
  db/
    database.ts                   — SQLite setup, queries, and the in-memory hero cache
    migrations/
      001_initial.ts              — initial schema (news settings, seen posts)
      002_hero_tables.ts          — hero, matchup, and synergy tables
      003_hero_type_complexity.ts — adds hero type and complexity columns
      004_seen_posts_per_guild.ts — tracks seen posts per server
      005_steam_links.ts          — Discord user to Steam account links
      006_seen_posts_source.ts    — tracks seen posts per news source
      index.ts                    — ordered list of migrations
  jobs/
    backupJob.ts      — cron job for automatic database backups (daily at 05:00)
    heroPoller.ts     — cron job for polling deadlock-api.com (on startup, then daily at 06:00)
    newsPoller.ts     — cron jobs for official news (RSS, every 2 minutes) and third-party news (every 15 minutes)
    newsSources.ts    — turns posts from each source into the shared post shape
    postNews.ts       — posts news to every server's news channel
  schemas/
    heroes.ts         — zod schemas for deadlock-api.com responses
  types/
    heroes.ts         — Hero, HeroMatchup, and HeroSynergy types
  utils/
    apiCache.ts       — short-lived cache for on-demand API calls
    backupRetention.ts — picks which automatic backups to keep
    deadlockApi.ts    — deadlock-api.com client
    formatUtils.ts    — HTML/BBCode stripping and section splitting
    logger.ts         — timestamped logger
    steamApi.ts       — Steam News API client
    steamRss.ts       — Steam RSS feed client for official news
    steamId.ts        — Steam ID parsing and conversion
    version.ts        — bot version from package.json
    visibility.ts     — the visibility option and reply flags
  index.ts            — bot entry point
  interactions.ts     — routes interactions to commands, replies when a command fails
  deploy.ts           — slash command registration script
test/                 — tests, mirroring src/ (see Testing)
  fixtures/           — saved real responses, such as Steam's RSS feed
  helpers/            — fakes for fetch, console, Discord interactions, the news client and Steam's RSS feed
  setup.ts            — points every test file at an in-memory database
scripts/
  backup.mjs          — manual database backup script (VACUUM INTO)
  release-notes.mjs   — prints a version's CHANGELOG section, used by the release workflow
  update.sh           — updates a server to a release bundle (see DEPLOYMENT.md)
.github/workflows/
  ci.yml              — checks every pull request to main
  release.yml         — builds and publishes the release bundle when a vX.Y.Z tag is pushed
data/
  database.sqlite     — production SQLite database (gitignored)
  database.dev.sqlite — development SQLite database (gitignored)
  backups/
    automatic/        — daily backups, pruned automatically (gitignored)
    manual/           — npm run backup copies, never pruned (gitignored)
```

The database runs in WAL mode, so `-wal` and `-shm` files may appear next to it while the bot is running. Don't delete them while the bot is running: they can hold recent writes.

## Hero Data

Hero stats, matchups, and synergies are stored in the database and kept up to date by `src/jobs/heroPoller.ts`, which runs once on startup and then daily at 06:00 (server time).

The poller fetches data from [deadlock-api.com](https://deadlock-api.com) via `src/utils/deadlockApi.ts`, validates the responses against the zod schemas in `src/schemas/heroes.ts`, and writes them in a single transaction: `clearHeroData` empties the hero tables, then `upsertHero`, `upsertHeroMatchup`, and `upsertHeroSynergy` from `src/db/database.ts` write the fresh data. Commands therefore see either the old data or the new, never a half-finished refresh, and heroes or pairs the API no longer returns are removed. If any response is an empty list, the refresh is skipped and the existing data is kept. All hero stat endpoints are filtered to Phantom 1+ ranked matches (`min_average_badge=90`).

Database tables for hero data are created by the migrations in `src/db/migrations/`, which run automatically on startup via `runMigrations`, a `PRAGMA user_version`-based migration runner in `src/db/database.ts`. Each migration runs in a transaction with its version bump, so a failed migration leaves the database at the previous version.

All deadlock-api requests time out after 15 seconds, so a stalled request fails the refresh instead of hanging it.

## News

News comes from two sources, each polled by its own job in `src/jobs/newsPoller.ts`:

- **Official posts** come from Steam's RSS feed for Deadlock (`src/utils/steamRss.ts`), polled every 2 minutes. The feed is cached for 2 minutes, while the Steam News API is cached for about an hour, so this is how patch notes arrive within minutes. Its posts are HTML, which `htmlToText` in `src/utils/formatUtils.ts` turns into the same text layout as the News API's BBCode. The feed has no author, so these posts get a fixed "Steam announcement" footer.
- **Third-party articles** come from the Steam News API (`src/utils/steamApi.ts`), polled every 15 minutes, and only go to servers in `all` mode. The API also returns the official posts, which this poll leaves out.

Both polls post through `postNewsToGuilds` in `src/jobs/postNews.ts`: oldest first, to each server's news channel, with up to 10 servers at a time. Each poll skips a run while its previous one is still going.

`seen_posts` tracks posted news per server and source (`steam-rss` or `steam-api`), since the two sources use different IDs for the same post. Each poll prunes only its own source's rows. A server that has seen News API posts but no RSS posts used the bot before official news came from RSS, so its first RSS poll marks the current official posts as seen instead of posting them. A server with no seen posts at all, such as after `npm run clear-seen`, gets them posted. At startup the official poll runs before the third-party one, so third-party rows can't make a server look like it came from before RSS.

## Backups

`src/jobs/backupJob.ts` runs daily at 05:00 (server time), an hour before the hero refresh. It calls `backupDatabase` in `src/db/database.ts`, which writes a copy with `VACUUM INTO` to `data/backups/automatic/`, then empties the `REGENERATED_TABLES` in the copy and compacts it. The same list is used by `clearHeroData`, so a new daily-refreshed table only needs to be added there to be left out of backups too. Backups keep the schema and `user_version`, so a restore is a file copy.

After each backup the job deletes old automatic backups that `selectBackupsToKeep` in `src/utils/backupRetention.ts` doesn't select (3 daily, 2 weekly, 2 monthly; see DEPLOYMENT.md). Backup files are named `database-<timestamp>.sqlite`, or `database.dev-<timestamp>.sqlite` in development. The job only considers files with the current environment's prefix, and never deletes files that don't match the pattern. A failed backup is logged and never crashes the bot.

`npm run backup` (`scripts/backup.mjs`) writes full copies to `data/backups/manual/`, which the job never touches.

## Caching

There are two caching layers, one for each kind of data.

### Hero data (in memory)

Hero data only changes on the daily refresh, so `src/db/database.ts` keeps a snapshot of the `heroes`, `hero_matchups`, and `hero_synergies` tables in memory. The hero getters (`getAllHeroes`, `getHeroById`, `getHeroByName`, `getHeroMatchups`, `getHeroSynergies`, `getRandomHero`) read from it, never from SQLite.

- The snapshot is loaded when the database module is first imported, so data from the last refresh is served from startup.
- The hero poller calls `refreshHeroCache()` after its transaction commits. A failed or skipped refresh leaves both the database and the snapshot unchanged.
- The getters return shared arrays typed `readonly`. Copy before sorting or otherwise mutating them (`[...heroes].sort(...)`).

Future daily-refreshed tables (e.g. ranks) should follow the same pattern: load at startup, rebuild after each successful refresh.

### On-demand API calls (short-lived)

Live data fetched per command (e.g. a player's matches) can't be preloaded. Wrap those fetches in a cache from `createApiCache` in `src/utils/apiCache.ts`, backed by [lru-cache](https://www.npmjs.com/package/lru-cache). Create one cache per kind of data, with its own TTL and size limit:

```ts
const matchHistoryCache = createApiCache<number, MatchHistory>({ ttlMs: 60_000, max: 500 });

const history = await matchHistoryCache.get(accountId, () => fetchMatchHistory(accountId));
```

- Concurrent calls for the same key share one in-flight request.
- Failed requests are never cached; the next call retries.
- Entries expire after `ttlMs`, and the least recently used are evicted past `max`, so memory stays bounded.

Low-frequency per-server reads (news settings, seen posts) are not cached.

## Linting and Formatting

Both cover `src/`, `test/` and `scripts/`. The plain scripts only check and never change files; the `:fix` variants write changes:

```bash
npm run lint          # check
npm run format        # check
npm run lint:fix      # auto-fix
npm run format:fix    # auto-format
npm run typecheck     # type-check src/, test/ and scripts/
```

`npm run build` only compiles `src/`, and tsx doesn't check types when running tests, so `typecheck` is what catches type errors in tests and scripts.

CI runs `format`, `lint`, `typecheck`, `build` and `test` on every pull request to `main`, and the PR can't be merged until it passes.

## Testing

```bash
npm test                 # run every test
npm run test:coverage    # the same, plus a coverage report
```

Tests use Node's built-in test runner (`node:test` with `node:assert/strict`) through tsx, so they need no extra dependencies. They live in `test/`, mirroring `src/`: the tests for `src/utils/steamId.ts` are in `test/utils/steamId.test.ts`. Every new or changed piece of code comes with tests in the same PR.

Always run tests through the npm scripts. They load tsx, which resolves the `.js` imports to the `.ts` sources, and `test/setup.ts`, which keeps tests away from the real database.

### What tests never touch

- **The real database.** `test/setup.ts` sets `DB_PATH=:memory:` before each test file. Each test file runs in its own process, so it gets its own fresh, fully migrated in-memory database. Use different IDs in each test (servers, users), since the database is shared by the tests within a file.
- **The network.** Replace `fetch` with `mockFetch(t, respond)` from `test/helpers/fetch.ts` in any test that would call an API. It records each request and resets when the test ends.
- **Discord.** Commands are called with fake interactions from `test/helpers/interactions.ts` (`chatInput`, `autocomplete`, `button`, `selectMenu`), which record every `reply`, `deferReply`, `editReply`, `followUp`, `update` and `respond`. `onlyResponse`, `payloadOf`, `embedOf` and `componentsOf` read what was sent. The news poller uses the fake client in `test/helpers/newsClient.ts`.
- **`data/`.** Tests that need real files, such as backups, create a temporary folder with `mkdtempSync(join(tmpdir(), 'possydeadlock-'))` and delete it in `t.after`.

### Other helpers

- `captureConsole(t)` from `test/helpers/console.ts` silences console output for one test and returns what was logged, for checking log and error messages.
- `heroRow(id, name, overrides)` from `test/helpers/heroes.ts` builds a hero for `upsertHero`. Call `refreshHeroCache()` after changing hero data, as the hero poller does.
- Time-dependent code uses `t.mock.timers.enable({ apis: ['Date'], now })`, and `cron.schedule` can be replaced with `t.mock.method(cron, 'schedule', …)` to check a job's schedule without running it.

### Coverage

`npm run test:coverage` prints line, branch and function coverage per file. There are no coverage thresholds, and CI doesn't run it; use it to find code nothing tests.
