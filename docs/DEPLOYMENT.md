# Deployment

The bot runs on the server from a release bundle: a tarball attached to each [GitHub release](https://github.com/TyostoKarry/PossyDeadlock/releases) with the built code and its production dependencies. The server doesn't need git, the source code, dev dependencies or a build step.

## Prerequisites

- A Linux server
- Node.js >= 24.22.1
- npm >= 11.10.0
- [pm2](https://pm2.keymetrics.io/) for process management
- `curl`, `tar` and `sha256sum` (included in most Linux distributions)

## Create a Production Bot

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

## Server Setup

### 1. Download the release

Pick the version from the [releases page](https://github.com/TyostoKarry/PossyDeadlock/releases), then download and check its bundle into a new folder:

```bash
TAG=vX.Y.Z
mkdir -p ~/PossyDeadlock/releases && cd ~/PossyDeadlock
curl -fL -o releases/possydeadlock-$TAG.tar.gz https://github.com/TyostoKarry/PossyDeadlock/releases/download/$TAG/possydeadlock-$TAG.tar.gz
curl -fL -o releases/possydeadlock-$TAG.tar.gz.sha256 https://github.com/TyostoKarry/PossyDeadlock/releases/download/$TAG/possydeadlock-$TAG.tar.gz.sha256
(cd releases && sha256sum -c possydeadlock-$TAG.tar.gz.sha256)
tar -xzf releases/possydeadlock-$TAG.tar.gz --strip-components=1
```

`sha256sum -c` should print `OK`. The checksum only catches a broken download; it doesn't prove where the file came from.

### 2. Configure environment

Copy `.env.example` to `.env` and fill in your production values:

```bash
cp .env.example .env
```

```env
DISCORD_TOKEN=your_prod_bot_token_here
CLIENT_ID=your_prod_bot_client_id_here
ENVIRONMENT=production
PM2_APP_NAME=possydeadlock
```

- **DISCORD_TOKEN**: [Discord Developer Portal](https://discord.com/developers/applications) → Your App → **Bot** → Token → Reset Token
- **CLIENT_ID**: [Discord Developer Portal](https://discord.com/developers/applications) → Your App → **General Information** → Application ID
- **ENVIRONMENT**: set to `production` to use `data/database.sqlite`
- **PM2_APP_NAME**: the name of the bot's pm2 process. Required: `ecosystem.config.cjs` refuses to load without it. Each bot on the same machine needs its own name; see [Running a second instance](#running-a-second-instance).

### 3. Register slash commands

```bash
npm run deploy
```

### 4. Start with pm2

```bash
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup
```

`pm2 save` persists the process list so it survives reboots. `pm2 startup` generates a startup script so pm2 itself starts on boot.

pm2 reads `ecosystem.config.cjs` only on `pm2 start ecosystem.config.cjs`. To rename the process later, change `PM2_APP_NAME`, run `pm2 delete <old name>`, then start it again with `pm2 start ecosystem.config.cjs` and `pm2 save`.

## npm Scripts on the Server

From a release bundle, these scripts work:

| Script | Description |
|---|---|
| `npm run start` | Run the bot without pm2 (pm2 runs it the same way) |
| `npm run deploy` | Register slash commands with Discord |
| `npm run backup` | Back up the database to `data/backups/manual/` |
| `npm run clear-seen` | Forget which news posts were already posted, so they're posted again |

The other scripts in `package.json` (`dev`, `build`, `lint`, `test` and the `:dev` variants) need a full git checkout with dev dependencies.

## Updating

From the bot's folder:

```bash
./scripts/update.sh vX.Y.Z
```

The script:

1. Checks that `.env` has a `PM2_APP_NAME`, and that no pm2 process with that name runs from a different folder.
2. Downloads the release tarball and its checksum into `releases/` and verifies them.
3. Unpacks the release into a temporary folder in `releases/`, prints which version it updates from and to, and checks it against the server:
   - the release's minimum Node.js version, against both this shell's Node.js and the one pm2 runs the bot on (see [Updating Node.js](#updating-nodejs))
   - the database's version, which must not be newer than the release knows (see [Rolling back](#rolling-back))
4. Warns about settings in the new `.env.example` that are missing from `.env`. It doesn't stop for these, so add them and restart the bot if the release needs them.
5. Backs up the database with `npm run backup`.
6. Stops the bot, replaces `dist/`, `node_modules/`, `docs/`, `scripts/` and the other files from the bundle, and registers the slash commands. `.env`, `data/` and `releases/` are never touched.
7. Starts the bot (or, on the first run in a folder pm2 doesn't know yet, `pm2 start ecosystem.config.cjs`) and runs `pm2 save`.
8. Keeps the 3 newest tarballs in `releases/`, and removes the temporary folder.

If any step fails, the script stops and says why. Up to step 5, nothing has changed and the bot keeps running. After the bot is stopped, it stays stopped rather than running a half-updated version: fix the problem and run the script again, or install the previous release. The checks in step 3 catch the known reasons for that; what's left is things like Discord rejecting the slash command registration, or a full disk.

Before updating, check [UPGRADING.md](UPGRADING.md) for anything the release needs done by hand. The same steps are in the release notes, under **Upgrading**. When skipping versions, do the steps of every release in between.

`update.sh` restarts the existing pm2 process with the settings pm2 saved when it was first started. If a release changes `ecosystem.config.cjs`, its notes will say so; then run `pm2 delete <name>`, `pm2 start ecosystem.config.cjs` and `pm2 save` once after updating.

### Updating Node.js

When a release needs a newer Node.js than the server has, its UPGRADING section says so, and `update.sh` stops at step 3 with the bot still running. pm2 finds Node.js through the environment it saved when the bot was first started, so a plain restart keeps the old version. `pm2 restart --update-env` from a shell that uses the new version moves the bot over. With nvm, in the bot's folder:

```bash
pm2 -v                                # note pm2's version: nvm installs global packages per Node.js version
nvm install                           # installs and switches to the Node.js version in .nvmrc
npm install -g pm2@<that version>
pm2 restart <name> --update-env       # the current release, now on the new Node.js
pm2 save
./scripts/update.sh vX.Y.Z
```

The bot is down only for the restart. `pm2 save` keeps the new Node.js after a reboot. New shells still start with nvm's default version, which `update.sh` would refuse next time; `nvm alias default <version>` changes it.

### Rolling back

Stop the bot and restore the backup `update.sh` took before the update you're undoing, then install the older release:

```bash
pm2 stop <name>
cp data/backups/manual/database-<timestamp>.sqlite data/database.sqlite
rm -f data/database.sqlite-wal data/database.sqlite-shm
./scripts/update.sh vX.Y.Z   # the older version
```

`<name>` is the `PM2_APP_NAME` from `.env`. Use the backup taken by the update you're undoing; its output showed the file name. Anything the bot saved since that update is lost, such as news settings or Steam links changed in the meantime.

Restore the backup first: an older release refuses a database a newer one has upgraded. `update.sh` checks this before stopping anything, and without the restore it stops with `the database is at version N, but X.Y.Z only knows M`. Restoring is only required when the newer release upgraded the database (its update logged `DB: applied migration N`); without that, you can skip the restore and keep the newer data.

### Switching from a git checkout

Releases up to v0.2.1 ran from a git checkout. Switching such a server to the bundle is a one-time upgrade step, described in [UPGRADING.md](UPGRADING.md) under the first release with a bundle.

## Running a Second Instance

A second bot on the same machine, such as a test bot, needs its own:

- **folder**, set up as in [Server Setup](#server-setup)
- **Discord application**, with its own `DISCORD_TOKEN` and `CLIENT_ID` in its `.env`
- **`PM2_APP_NAME`**, e.g. `possydeadlock-test`
- **database**, which it gets automatically in its own `data/` folder

Don't copy `.env` from another instance without changing `PM2_APP_NAME`. With two folders using the same name, pm2 would treat them as one process. `update.sh` refuses to run when a pm2 process with this folder's name runs from another folder.

## Backups

Backups are written with SQLite's `VACUUM INTO`, which makes a consistent copy and is safe while the bot is running. Don't back up by copying `database.sqlite` while the bot is running: the database runs in WAL mode, so recent writes may still be in `database.sqlite-wal`, and a copy taken mid-write can be inconsistent.

### Automatic backups

The bot backs up the database every day at 05:00 (server time) to `data/backups/automatic/database-<timestamp>.sqlite`. After each backup, older automatic backups are deleted except:

- **3 daily:** the 3 newest backups
- **2 weekly:** the first backup of each of the 2 most recent weeks (weeks start on Monday, UTC)
- **2 monthly:** the first backup of each of the 2 most recent months (UTC)

One backup can count toward several of these, so there are usually fewer than 7 files. If the bot was down on a Monday or the 1st, the first backup after that takes the weekly or monthly slot.

Automatic backups leave out the tables that are rebuilt daily from deadlock-api.com. The tables themselves are kept, only their rows are dropped. After restoring one, commands that use those tables have no data until they're refilled on startup.

### Manual backups

```bash
npm run backup
```

This writes a full copy of the database, including the daily-rebuilt tables, to `data/backups/manual/database-<timestamp>.sqlite`. Take one before anything risky, such as manual edits. `update.sh` takes one before every update. Manual backups are never deleted automatically; remove them by hand when you no longer need them.

The first start after upgrading to WAL mode switches the database over, so don't run `backup` or `clear-seen` at the same moment.

### Restoring a backup

```bash
pm2 stop <name>
cp data/backups/<automatic|manual>/database-<timestamp>.sqlite data/database.sqlite
rm -f data/database.sqlite-wal data/database.sqlite-shm
pm2 start <name>
```

`<name>` is the `PM2_APP_NAME` from `.env`. Remove the leftover `-wal` and `-shm` files before starting. Otherwise SQLite applies the old log to the restored file, which can corrupt it.

All backups are stored on the same disk as the database. They protect against corruption and bad migrations, not against losing the server, so copy important backups somewhere else.

## Hero Data

The `/heroes` commands are backed by data from [deadlock-api.com](https://deadlock-api.com), a public API that requires no API key or extra configuration. The bot fetches hero stats, matchups, and synergies on startup and then daily at 06:00 (server time), storing them in the same SQLite database used for news settings. The required tables are created automatically by the built-in migration runner.

## Useful pm2 Commands

`<name>` is the `PM2_APP_NAME` from `.env`.

| Command | Description |
|---|---|
| `pm2 status` | Show running processes |
| `pm2 logs <name>` | Tail live logs |
| `pm2 restart <name>` | Restart the bot |
| `pm2 stop <name>` | Stop the bot |
| `pm2 delete <name>` | Remove from pm2 |
