#!/usr/bin/env bash
# Packs dist/ as an update for apps that are already installed, signed with the key of the app.
# Use: scripts/web-update.sh <version> <private key, pem> <folder>. Run `npm run android:sync` first.
set -euo pipefail
version=$1 key=$2
mkdir -p "$3"
out=$(cd "$3" && pwd)
side=$(cat android/app/src/main/assets/native-id.txt)
pages=$(mktemp -d)
trap 'rm -rf "$pages"' EXIT
cp -r dist/. "$pages"
printf 'version=%s\nnative=%s\n' "$version" "$side" > "$pages/update.txt"
rm -f "$out/web-$side.zip"
(cd "$pages" && zip -qrX "$out/web-$side.zip" .)
openssl dgst -sha256 -sign "$key" -out "$out/web-$side.zip.sig" "$out/web-$side.zip"
echo "$out/web-$side.zip"
