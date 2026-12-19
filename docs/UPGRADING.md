# Upgrading

What someone running the bot has to do for each release, beyond what `scripts/update.sh` does. `update.sh` already downloads and installs the release with its dependencies, registers the slash commands and backs up the database, and database migrations run automatically. The [CHANGELOG](CHANGELOG.md) says what changed; this file says what to do about it. Each release's section is also in its GitHub release notes, under **Upgrading**.

- Sections are newest first. When skipping versions, do every section in between, oldest first.
- A section can have **Settings** (changes to `.env`), **Manual steps** and **Discord Developer Portal**. A release with nothing to do says "No manual steps."
- To go back to an older release, see [DEPLOYMENT.md § Rolling back](DEPLOYMENT.md#rolling-back). An older release can't use a database a newer one has upgraded, so rolling back may need the backup `update.sh` took.
- Releases up to 0.2.1 ran from a git checkout and were updated with `git pull`, `npm ci`, `npm run build` and `pm2 restart possydeadlock`. Their sections list what was needed on top of that.

## [Unreleased]

## [0.9.2] - 2026-12-19

No manual steps. This update still runs the previous update.sh; its new checks apply from the next update.

## [0.9.1] - 2026-12-15

No manual steps. The first official news check after the update marks the current official posts as seen without posting them, so it's normal that nothing is posted right away.

## [0.9.0] - 2026-12-10

### Settings

- `PM2_APP_NAME` (required) names the bot's pm2 process. Set it to `possydeadlock` to keep the current name. Step 4 below adds it.

### Manual steps

This is the first release with a ready-to-run bundle. A server that runs an earlier version from a git checkout switches to the bundle once, by hand: `update.sh` arrives with the bundle, and earlier versions have no `npm run backup`. The old folder stays untouched, so you can go back to it.

1. Install Node.js 24.22.1 or newer, and pm2 for it. With nvm, note the pm2 version first, since nvm installs global packages per Node.js version:

   ```bash
   pm2 -v
   nvm install 24.22.1
   nvm use 24.22.1
   npm install -g pm2@<that version>
   ```

   Run the rest of these steps in a shell that uses the new Node.js: pm2 starts the bot with the shell's Node.js.

2. Stop the bot and move the old folder aside. The old folder keeps the database as it was.

   ```bash
   pm2 stop possydeadlock
   mv ~/PossyDeadlock ~/PossyDeadlock-old
   ```

3. Download and extract the release into a new `~/PossyDeadlock`, as in [DEPLOYMENT.md § Server Setup](DEPLOYMENT.md#1-download-the-release).

4. Copy the database and `.env` across, then list the settings the new `.env.example` has and `.env` doesn't:

   ```bash
   cd ~/PossyDeadlock
   cp -r ~/PossyDeadlock-old/data .
   cp ~/PossyDeadlock-old/.env .
   grep -oE '^[A-Za-z_][A-Za-z0-9_]*=' .env.example | tr -d '=' | while read -r key; do
     grep -qE "^$key=" .env || echo "Missing from .env: $key"
   done
   ```

   Add each missing setting to `.env`; `.env.example` describes them. `PM2_APP_NAME` is always among them: set it to `possydeadlock`. Run the check again until it prints nothing.

5. Replace the old pm2 process with the new one, and register the slash commands:

   ```bash
   pm2 delete possydeadlock
   npm run deploy
   pm2 start ecosystem.config.cjs
   pm2 save
   ```

6. Check `pm2 logs possydeadlock` for `Ready!`. `npm run deploy` already upgraded the database, so its log showed the `DB: applied migration N` lines.

To go back: `pm2 delete possydeadlock`, then in `~/PossyDeadlock-old`, using its old Node.js version (`nvm use`), run `npm run deploy` and `pm2 start ecosystem.config.cjs`, then `pm2 save`. The old folder still has its own database, from before the switch.

From then on, update with `./scripts/update.sh`.

## [0.2.1] - 2026-06-21

### Manual steps

- Update Node.js to 24.17.0 or newer before `npm ci`. `npm ci` refuses to install on an older version.

## [0.2.0] - 2026-06-14

### Manual steps

- Run `npm run deploy` before restarting, to register the new `/heroes` and `/help` commands. The hero tables are created automatically, and filled from deadlock-api.com when the bot starts.

## [0.1.1] - 2026-05-31

### Settings

- Add `ENVIRONMENT=production` to `.env`. Only `development` changes anything (it uses a separate `database.dev.sqlite`), so the production database stays `data/database.sqlite` either way.

### Manual steps

- This release adds a pm2 config. If the bot ran with `npm run start`, stop it and run it under pm2 instead: `pm2 start ecosystem.config.cjs`, `pm2 save`, then `pm2 startup` so it starts on boot.

## [0.1.0] - 2026-05-28

No manual steps. This is the first release.
