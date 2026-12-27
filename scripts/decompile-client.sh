#!/usr/bin/env bash
set -euo pipefail

VERSION="${1:-26.4.1}"
OUT="${2:-decompile-${VERSION}}"
mkdir -p "$OUT"
command -v curl >/dev/null || { echo 'curl is required' >&2; exit 1; }
command -v jq >/dev/null || { echo 'jq is required' >&2; exit 1; }
command -v java >/dev/null || { echo 'Java is required' >&2; exit 1; }

MANIFEST="$OUT/version_manifest_v2.json"
curl -fL --retry 3 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json' -o "$MANIFEST"
VERSION_URL="$(jq -r --arg v "$VERSION" '.versions[] | select(.id == $v and .type == "release") | .url' "$MANIFEST" | head -n1)"
if [[ -z "$VERSION_URL" || "$VERSION_URL" == "null" ]]; then
  echo "Release $VERSION was not found in Mojang's official version manifest." >&2; exit 1
fi
curl -fL --retry 3 "$VERSION_URL" -o "$OUT/${VERSION}.json"
CLIENT_URL="$(jq -r '.downloads.client.url' "$OUT/${VERSION}.json")"
CLIENT_SHA1="$(jq -r '.downloads.client.sha1' "$OUT/${VERSION}.json")"
curl -fL --retry 3 "$CLIENT_URL" -o "$OUT/client.jar"
ACTUAL_SHA1="$(sha1sum "$OUT/client.jar" | awk '{print $1}')"
if [[ "$ACTUAL_SHA1" != "$CLIENT_SHA1" ]]; then
  echo "Client JAR SHA-1 mismatch: expected $CLIENT_SHA1, got $ACTUAL_SHA1" >&2; exit 1
fi

echo 'Fetching the latest regular Vineflower release from GitHub…'
RELEASE="$(curl -fsSL https://api.github.com/repos/Vineflower/vineflower/releases/latest)"
VF_URL="$(printf '%s' "$RELEASE" | jq -r '[.assets[] | select(.name | test("\\.jar$") and (test("slim")|not))] | first | .browser_download_url // empty')"
VF_NAME="$(printf '%s' "$RELEASE" | jq -r '[.assets[] | select(.name | test("\\.jar$") and (test("slim")|not))] | first | .name // empty')"
if [[ -z "$VF_URL" ]]; then
  echo 'No regular Vineflower .jar asset was found in the latest release.' >&2; exit 1
fi
curl -fL --retry 3 "$VF_URL" -o "$OUT/$VF_NAME"

mkdir -p "$OUT/decompiled"
java -jar "$OUT/$VF_NAME" "$OUT/client.jar" "$OUT/decompiled"
echo "Done. Client JAR: $OUT/client.jar"
echo "Decompiled sources: $OUT/decompiled"
