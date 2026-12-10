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

    # A .env copied from another instance would make this one stop and replace that one.
    local running_dir
    running_dir="$(pm2_cwd "$name")"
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

    warn_missing_env_keys "releases/$tarball"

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
    echo "Updated $name to $tag."
}

STOPPED=""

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

# Prints the folder the named pm2 process runs from, or nothing if there's no such process.
pm2_cwd() {
    pm2 jlist | node -e '
        const lines = require("node:fs").readFileSync(0, "utf8").trim().split("\n");
        const app = JSON.parse(lines.at(-1)).find((entry) => entry.name === process.argv[1]);
        if (app) console.log(app.pm2_env.pm_cwd);
    ' "$1"
}

# Warns about settings the new release's .env.example has and .env doesn't.
warn_missing_env_keys() {
    local key
    tar -xzf "$1" -O possydeadlock/.env.example |
        grep -oE '^[A-Za-z_][A-Za-z0-9_]*=' | tr -d '=' |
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
