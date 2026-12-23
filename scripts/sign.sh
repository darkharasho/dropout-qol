#!/bin/bash
# Submit the current version to addons.mozilla.org (listed).
# Needs AMO_JWT_ISSUER / AMO_JWT_SECRET (from https://addons.mozilla.org/developers/addon/api/key/).
# Bump "version" in src/manifest.json first: AMO never accepts the same version twice.
set -eu
REPO="$(cd "$(dirname "$0")/.." && pwd)"
: "${AMO_JWT_ISSUER:?set AMO_JWT_ISSUER}" "${AMO_JWT_SECRET:?set AMO_JWT_SECRET}"
META=()
# Full listing metadata only for the first submission; later versions just need a license.
[ -f "$REPO/.amo-submitted" ] || META=(--amo-metadata "$REPO/amo-metadata.json")
npx -y web-ext@latest sign -s "$REPO/src" -a "$REPO/dist" --channel listed \
  --api-key "$AMO_JWT_ISSUER" --api-secret "$AMO_JWT_SECRET" "${META[@]}" --approval-timeout 0
touch "$REPO/.amo-submitted"
