# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.9.3]

### Added

- Automatic daily database backups at 05:00 to `data/backups/automatic/`, with tiered retention: the 3 newest, plus the first backup of each of the last 2 weeks and 2 months. Older automatic backups are deleted. They leave out the tables rebuilt daily from deadlock-api.com, which are refilled on startup.
- `npm run backup` writes a full, consistent copy of the database to `data/backups/manual/`, safe to run while the bot is running. Manual backups are deleted after 60 days, since they hold Steam links that users may have deleted since. See the Backups section in DEPLOYMENT.md for how to restore one.
- `/steam` commands for linking your Steam account to your Discord account: `link` (by account ID, SteamID64, or profile link), `unlink`, `show`, and `list-linked` to see which members of the server have linked. You appear in a server's `list-linked` after using `/steam link` there. Your link is shared by all servers, so running it in another server keeps the link and lists you there too. All replies are only visible to you.
- A short-lived cache for live deadlock-api lookups. Repeated lookups will be served from memory instead of calling the API again. Adds the `lru-cache` dependency.
- Tests for the existing code with Node's built-in test runner (`npm test`), plus a `typecheck` script. CI now runs both on every pull request.
- News can be posted in announcement channels. Posts there are published, so servers that follow the channel get them too. Past Discord's limit of 10 publishes per channel per hour, posts still go out in your server but stay unpublished. `/news set-channel` now only offers text and announcement channels to pick from.
- Each release comes with a ready-to-run bundle, `possydeadlock-vX.Y.Z.tar.gz`, plus a `.sha256` checksum: the built bot with its production dependencies, the pm2 config, `.env.example`, `.nvmrc`, the scripts and the docs. With nvm, `nvm install` in the bot's folder installs a Node.js version the release supports. The server no longer needs git, dev dependencies or a build step. See DEPLOYMENT.md for setting up from a bundle, and UPGRADING.md for switching an existing git checkout over.
- `./scripts/update.sh vX.Y.Z` updates the bot to a release: it downloads and verifies the bundle, prints which version it updates from and to, and checks the release against the server: it stops with a message, while the bot keeps running, when this shell's Node.js or the one pm2 runs the bot on is older than the release needs, or when the database was upgraded by a newer release, as when going back to an older release without restoring the backup first. It then warns about settings missing from `.env`, backs up the database, stops the bot, replaces the code, registers the slash commands and starts the bot again. If a step fails, it stops there, and a bot it stopped stays stopped instead of running half-updated. DEPLOYMENT.md has the steps for moving the bot to a newer Node.js.
- `PM2_APP_NAME` in `.env` sets the bot's pm2 process name, so several bots can run on one machine. It's required: add `PM2_APP_NAME=possydeadlock` to an existing `.env` to keep the current name. `update.sh` refuses to run when a pm2 process with that name runs from a different folder.
- `docs/UPGRADING.md` lists what to do when upgrading to each release, beyond running `update.sh`: new settings, manual steps and Discord Developer Portal changes, or "No manual steps." Each release's notes now include its upgrade steps under **Upgrading**.
- The bot can be added to your Discord account as well as to a server. Added to your account, `/heroes`, `/steam` and `/help` work in DMs with the bot and in servers that haven't added it. There, replies are always private, and choosing `Public` adds a note that public replies only work in servers with the bot. In DMs, replies are normal messages. `/steam list-linked` outside servers with the bot lists the servers you're listed in instead of a server's members. The General topic of `/help` has a link for adding the bot. See UPGRADING.md for the Developer Portal settings this needs.
- A privacy policy (PRIVACY.md) and terms of service (TERMS.md) for the bot run by TyostoKarry. The policy says what the bot stores and logs, for how long, and how to delete it.
- `/help topic:Privacy` shows what the bot stores and how to delete it. It and the General topic link the privacy policy and terms set with `PRIVACY_URL` and `TERMS_URL` in `.env`. Both are optional and empty by default, so anyone running their own copy links their own. See DEPLOYMENT.md.

### Changed

- `/heroes` commands and `/news last-post` now reply privately by default, so results no longer fill up the channel. Use the new `visibility` option and choose `Public` to post a reply in the channel for everyone.
- Database upgrades now run atomically. A failed upgrade leaves the database at its previous version and logs which migration failed, instead of leaving it half-upgraded.
- The database now uses SQLite's WAL mode. `database.sqlite-wal` and `database.sqlite-shm` files may appear next to the database while the bot is running; don't delete them while it runs.
- `/heroes` commands and hero name autocomplete now read hero data from memory instead of querying the database on every call.
- The bot refuses to start on a database from a newer version, for example after going back to an older release. Restore the backup taken before the update, or update the bot again.
- `npm run deploy` now registers the slash commands from the built code, so in a git checkout it needs `npm run build` first.
- Official news and patch notes now arrive within a few minutes of Valve posting them, instead of up to an hour later. They come from Steam's RSS feed, checked every 2 minutes. Third-party articles in `all` mode still come from the Steam News API, now checked every 15 minutes. Adds the `fast-xml-parser` dependency.
- The first check after upgrading marks the current official posts as seen without posting them, so they aren't posted again.
- Official posts have "Steam announcement" as their footer instead of the author's name, since the RSS feed has no author.
- `/news set-channel` also skips the official posts already in the RSS feed, and `/news last-post` shows the newest official post from the RSS feed, or in `all` mode the newer of that and the newest third-party article.
- Stopping or restarting the bot now shuts it down cleanly: it stops its scheduled jobs, disconnects from Discord and closes the database, so recent writes are moved from `database.sqlite-wal` into `database.sqlite`.
- Error logs now include the stack trace, showing where the error happened, and errors that aren't standard error objects are logged instead of left out.
- When the bot is removed from a server, it deletes that server's news settings and seen posts. Servers it was removed from while offline are cleaned up on the next start, including the first start after upgrading. If the bot is invited back, it starts fresh: the old news channel and ping role are gone, and `/news set-channel` skips the posts already in the feeds again. Steam links are kept, since they belong to users, not servers.
- `/news` no longer shows up in DMs with the bot, where it couldn't do anything. Every command now sets where it can be installed and used instead of relying on Discord's defaults.
- Command log lines now say where the command was used: the server ID, the server ID with `not added` for a server that hasn't added the bot, or `DM`.
- The bot's output and errors now go to one log file, `logs/<PM2_APP_NAME>.log` in its own folder, instead of two in `~/.pm2/logs`. DEPLOYMENT.md covers setting up log rotation, which keeps logs for about 30 days.

### Fixed

- `/heroes` no longer shows heroes that were removed from the game, or matchup and synergy stats for pairs that dropped below the 100-match minimum. Each daily refresh now replaces the hero data instead of only adding to it.
- A stalled deadlock-api request no longer hangs the daily hero refresh. Requests now time out after 15 seconds, and the existing hero data is kept.
- The bot no longer crashes when a command fails after it has already replied. The error message is now sent as a follow-up instead.

- News posts now reach every server with a news channel set. Previously each post went only to the first server that accepted it, so other servers missed it (for example, an official post went to one server and never reached the others). Existing seen posts carry over on upgrade, so nothing is posted again.
- One server's deleted or hidden news channel no longer stops news for other servers. Previously every server checked after it got no news, on every poll, until that server changed its news channel. The missing channel is now logged as a warning.
- News posts are no longer lost when the bot can't post in the news channel. Previously each new post was marked as posted even though sending failed. The bot now checks its permissions first and skips that server until they're fixed, so the posts go out afterwards. `/news set-channel` refuses a channel where the bot is missing permissions and names them, and `/news config` shows a new Permissions line.
- Servers no longer get the same news post twice when a news check takes longer than the time between checks. A check that would start while the previous one is still running is now skipped. News also reaches every server faster: the bot posts to up to 10 servers at once instead of one at a time, and loads each post's preview image once instead of once per server.
- Choosing `@everyone` as the ping role now pings with `@everyone` instead of showing `@@everyone` in news posts and `/news config`. `/news set-ping-role` refuses `@everyone` when the bot is missing the Mention Everyone permission in the news channel, and `/news config` lists it as missing.
- Old news is no longer posted again after a restart. When news was quiet, a post older than 30 days could still be in Steam's latest posts, and its record of being posted was cleared on startup, so it was posted again with role pings. Records are now only cleared once their post has left the feed.
- `zod` is now a production dependency — it was listed as a dev dependency despite being used at runtime, so deploying with `npm ci --omit=dev` would crash the bot on startup
- When several news posts are new at once, for example after the bot was offline, they're now posted oldest first instead of newest first.
- Steam News API requests now time out after 15 seconds, so a stalled request no longer stops news from being posted.
- A stalled article page no longer holds up news. Loading a post's preview image now gives up after 5 seconds, and the post goes out without an image. A failed image load is logged as a warning.
- Crashes are now logged with a timestamp and their cause, and the bot exits so pm2 restarts it. Previously Node.js printed its own message without a timestamp, which was hard to match to the rest of the log. An error from the Discord connection is now logged instead of crashing the bot.

### Security

- Updated the Node.js requirement to 24.22.1 to pick up the October 2026 security release
- Resolved all reported dependency vulnerabilities (undici, zod, brace-expansion) by updating dependencies; the undici `overrides` pin is no longer needed and was removed

## [0.2.1] - 2026-06-21

### Fixed

- Hero pick rates were drastically too low — the calculation divided Phantom 1+ hero matches by the total match count across all ranks. The denominator is now scoped to the same Phantom 1+ bracket.

### Security

- Updated the Node.js requirement to 24.17.0 to pick up the June 2026 security releases
- Resolved all reported dependency vulnerabilities — bumped esbuild and pinned undici to a patched release via `overrides`

## [0.2.0] - 2026-06-14

### Added

- `/heroes` command group — `stats`, `matchup`, `list` (sortable and paginated), and `random` subcommands, backed by a daily-refreshed database from [deadlock-api.com](https://deadlock-api.com)
- `/help [topic]` command with an interactive dropdown for General, Deadlock API, Heroes, and News topics
- Preview images in `/news last-post` and auto-posted news embeds, extracted from article content or the official post's `og:image`
- Bot version shown in `/help`
- `docs/CHANGELOG.md` to track version history

### Removed

- Noisy "Polling for news..." log line that fired every 5 minutes regardless of activity

## [0.1.1] - 2026-05-31

Patch release with quality of life improvements and development workflow fixes.

### Added

- Graceful shutdown on SIGTERM/SIGINT
- `ENVIRONMENT` variable to separate dev and production, including separate SQLite databases
- pm2 ecosystem config for production deployment
- `docs/` with DEVELOPMENT.md, DEPLOYMENT.md, and COMMANDS.md

### Changed

- News poller now uses a cache-first channel lookup

### Fixed

- Deprecated ephemeral flag warnings

## [0.1.0] - 2026-05-28

Initial release. The bot monitors the Steam News API and posts Deadlock updates to a configured Discord channel.

### Added

- Automatic Deadlock news polling every 5 minutes via the Steam News API
- Two news modes: official Valve posts only, or all posts including third-party articles
- Full patch notes thread for official Valve posts, with section splitting
- Customizable role ping on new posts
- `/news set-channel` — enable/disable news posting
- `/news set-mode` — switch between official and all news
- `/news set-ping-role` — configure the ping role
- `/news config` — view current configuration
- `/news last-post` — fetch the latest post on demand

[Unreleased]: https://github.com/TyostoKarry/PossyDeadlock/compare/v0.9.3...HEAD
[0.9.3]: https://github.com/TyostoKarry/PossyDeadlock/compare/v0.2.1...v9.3.0
[0.2.1]: https://github.com/TyostoKarry/PossyDeadlock/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/TyostoKarry/PossyDeadlock/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/TyostoKarry/PossyDeadlock/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/TyostoKarry/PossyDeadlock/releases/tag/v0.1.0
