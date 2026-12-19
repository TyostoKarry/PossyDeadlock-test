#!/usr/bin/env bash
# Updates this bot to a release: downloads and verifies the bundle, backs up the database, stops
# the bot, replaces the code, registers the slash commands and starts the bot again.
# Usage: scripts/update.sh <tag>, e.g. scripts/update.sh v1.2.0
# REPO=owner/name picks the GitHub repository to download from.
#
# If any step fails, the script stops there. Once the bot has been stopped, it stays stopped
# until the update is finished by hand or the previous release is installed again.
set -Eeuo pipefail

REPO="${REPO:-TyostoKarry/PossyDeadlock}"
KEEP_RELEASES=3

# Everything runs inside main, so bash has read the whole script before the tarball replaces
# this file.
main() {
    local tag="${1:-}"
    if [[ ! "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
        echo "Usage: scripts/update.sh <tag>, e.g. scripts/update.sh v1.2.0" >&2
        exit 1
    fi

    local tool
    for tool in node npm pm2 curl sha256sum tar; do
        command -v "$tool" >/dev/null || fail "$tool is not installed."
    done

    # The app folder is the one above scripts/, wherever this is run from.
    cd "$(dirname "${BASH_SOURCE[0]}")/.."
    local app_dir
    app_dir="$(pwd -P)"

    # Fails when PM2_APP_NAME is missing from .env, before anything is changed.
    local name
    name="$(node -e "
        try {
            console.log(require('./ecosystem.config.cjs').apps[0].name);
        } catch (error) {
            console.error('update.sh: ' + error.message);
            process.exit(1);
        }
    ")"

    local from
    from="$(node -p "require('./package.json').version")"

    # A .env copied from another instance would make this one stop and replace that one.
    local running_dir
    running_dir="$(pm2_env "$name" pm_cwd)"
    if [[ -n "$running_dir" && "$(realpath -m "$running_dir")" != "$app_dir" ]]; then
        fail "The pm2 process '$name' runs from $running_dir, not from $app_dir. Set a different PM2_APP_NAME in this folder's .env."
    fi

    local tarball="possydeadlock-$tag.tar.gz"
    local url="https://github.com/$REPO/releases/download/$tag"
    echo "Downloading $tarball from $REPO"
    mkdir -p releases
    curl -fsSL --retry 3 -o "releases/$tarball" "$url/$tarball"
    curl -fsSL --retry 3 -o "releases/$tarball.sha256" "$url/$tarball.sha256"
    (cd releases && sha256sum -c "$tarball.sha256")

    # Unpacked on the side first, so the new release can be checked before anything is changed.
    STAGING="$(mktemp -d releases/staging.XXXXXX)"
    tar -xzf "releases/$tarball" -C "$STAGING" --strip-components=1
    local to
    to="$(node -p "require('./$STAGING/package.json').version")"
    echo "Updating $name from $from to $to"

    # The checks print their own message, so a failure exits without the line number.
    local app_node
    app_node="$(pm2_env "$name" node_version)"
    check_node_version "$STAGING/package.json" "$name" "$app_node" || exit 1
    if [[ -f data/database.sqlite ]]; then
        check_database_version "$STAGING/dist/db/migrations/index.js" "$to" || exit 1
    fi
    warn_missing_env_keys "$STAGING/.env.example"

    if [[ -f data/database.sqlite ]]; then
        npm run backup
    fi

    if [[ -n "$running_dir" ]]; then
        pm2 stop "$name"
        STOPPED="$name"
    fi

    # Replaces everything the bundle ships, so files a release removed don't linger. .env, data/
    # and releases/ are never in the tarball, so they stay as they are.
    rm -rf dist node_modules docs scripts
    tar -xzf "releases/$tarball" --strip-components=1

    npm run deploy

    if [[ -n "$running_dir" ]]; then
        pm2 start "$name"
    else
        pm2 start ecosystem.config.cjs
    fi
    STOPPED=""
    pm2 save

    prune_releases
    echo "Updated $name from $from to $to."
}

STOPPED=""
STAGING=""

fail() {
    echo "update.sh: $1" >&2
    exit 1
}

on_error() {
    # A failing subshell triggers this too; report it once, from the main shell.
    [[ "$BASH_SUBSHELL" -eq 0 ]] || return 0
    echo "update.sh: failed at line $1." >&2
    if [[ -n "$STOPPED" ]]; then
        echo "update.sh: '$STOPPED' is stopped. Fix the problem and run this again, or install the previous release." >&2
    fi
}
trap 'on_error $LINENO' ERR
trap '[[ -z "$STAGING" ]] || rm -rf "$STAGING"' EXIT

# Prints a field of the named pm2 process, such as pm_cwd (the folder it runs from) or
# node_version, or nothing if there's no such process.
pm2_env() {
    pm2 jlist | node -e '
        const lines = require("node:fs").readFileSync(0, "utf8").trim().split("\n");
        const app = JSON.parse(lines.at(-1)).find((entry) => entry.name === process.argv[1]);
        if (app) console.log(app.pm2_env[process.argv[2]]);
    ' "$1" "$2"
}

# Fails unless this shell's Node.js, which registers the slash commands, and the Node.js the pm2
# process runs on (if there is one) both meet the new release's engines.node, e.g. ">=24.22.1".
check_node_version() {
    node -e '
        const [packageJson, name, appNode] = process.argv.slice(1);
        const range = require(packageJson).engines?.node ?? "";
        const match = /^>=\s*(\d+)\.(\d+)\.(\d+)$/.exec(range);
        if (!match) {
            console.error(`update.sh: the new release needs Node.js "${range}", which this script cannot check.`);
            process.exit(1);
        }
        const needed = match.slice(1).map(Number);
        const tooOld = (version) => {
            const parts = version.replace(/^v/, "").split(".").map(Number);
            const i = needed.findIndex((part, index) => parts[index] !== part);
            return i !== -1 && parts[i] < needed[i];
        };
        const problems = [];
        if (tooOld(process.versions.node)) problems.push(`this shell uses ${process.versions.node}`);
        if (appNode && tooOld(appNode)) problems.push(`pm2 runs ${name} on ${appNode}`);
        if (problems.length > 0) {
            console.error(`update.sh: the new release needs Node.js ${needed.join(".")} or newer, but ${problems.join(" and ")}. See "Updating Node.js" in docs/DEPLOYMENT.md.`);
            process.exit(1);
        }
    ' "./$1" "$2" "$3"
}

# Fails if a newer release has upgraded the database past what the new release knows, which it
# would refuse. That happens when going back to an older release without restoring the backup.
check_database_version() {
    node --input-type=module -e '
        import { DatabaseSync } from "node:sqlite";
        import { pathToFileURL } from "node:url";
        const [migrationsFile, to] = process.argv.slice(1);
        const db = new DatabaseSync("data/database.sqlite", { readOnly: true });
        const { user_version: version } = db.prepare("PRAGMA user_version").get();
        db.close();
        const { migrations } = await import(pathToFileURL(migrationsFile).href);
        if (version > migrations.length) {
            console.error(`update.sh: the database is at version ${version}, but ${to} only knows ${migrations.length}. A newer release upgraded it. Restore the backup taken before that update (see "Rolling back" in docs/DEPLOYMENT.md), then run this again.`);
            process.exit(1);
        }
    ' "$1" "$2"
}

# Warns about settings the new release's .env.example has and .env doesn't.
warn_missing_env_keys() {
    local key
    grep -oE '^[A-Za-z_][A-Za-z0-9_]*=' "$1" | tr -d '=' |
        while read -r key; do
            if ! grep -qE "^$key=" .env; then
                echo "Warning: $key is in the new .env.example but not in .env." >&2
            fi
        done
}

# Keeps the newest tarballs in releases/ and deletes the rest with their checksums.
prune_releases() {
    local old
    ls -1t releases/possydeadlock-v*.tar.gz | tail -n +$((KEEP_RELEASES + 1)) |
        while read -r old; do
            rm -f "$old" "$old.sha256"
        done
}

main "$@"; exit