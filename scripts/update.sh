#!/usr/bin/env bash
# Updates a local install:  sudo bash scripts/update.sh      Takes a backup first; stops if anything fails.
set -euo pipefail
. "$(dirname "$0")/lib.sh"; load_env
say "Backing up"; bash "$ROOT/scripts/backup.sh"
cd "$ROOT"; old=$(git rev-parse HEAD)
say "Getting the new version"
git fetch --quiet --tags
target=${1:-$(git tag --list 'v*' --sort=-v:refname | head -1)}
[ -n "$target" ] || die "No released version found"
# Only versions signed by HygieneIQ are installed. Import the public key once with: gpg --import hygieneiq.asc
git verify-tag "$target" 2>/dev/null || { [ "${ALLOW_UNSIGNED:-0}" = 1 ] && echo "Installing an unsigned version because ALLOW_UNSIGNED=1"; } || die "$target is not signed by a trusted key. Nothing was changed."
git checkout --quiet "$target"
undo() { git -C "$ROOT" checkout --quiet "$old"; die "The update failed. The previous version is back in place; your data was not changed."; }
say "Installing"; node_deps || undo
cd "$ROOT/apps/web"; npx next build >"$DATA_DIR/build.log" 2>&1 || undo
npx prisma migrate deploy
command -v systemctl >/dev/null && systemctl restart hygieneiq hygieneiq-vision
say "Updated to $target"
