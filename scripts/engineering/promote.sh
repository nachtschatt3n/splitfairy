#!/usr/bin/env bash
set -euo pipefail
[[ "$GITHUB_REF_NAME" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ && "$IMAGE_DIGEST" =~ ^sha256:[a-f0-9]{64}$ ]]
version="$IMAGE:$GITHUB_REF_NAME"
errors=$(mktemp)
trap 'rm -f "$errors"' EXIT
version_digest() {
  docker buildx imagetools inspect "$version" --format '{{json .Manifest}}' |
    jq -er '.digest | select(test("^sha256:[a-f0-9]{64}$"))'
}
if current=$(version_digest 2>"$errors"); then
  [[ "$current" == "$IMAGE_DIGEST" ]] || { echo "Refusing to overwrite $version" >&2; exit 1; }
  echo "Version already has the tested digest"
else
  # Treat only an explicit missing manifest for this version as absence.
  grep -Fxq "ERROR: $version: not found" "$errors" || { echo "Cannot confirm absence of $version" >&2; exit 1; }
  docker buildx imagetools create --prefer-index=false --tag "$version" "${IMAGE}@${IMAGE_DIGEST}"
  [[ "$(version_digest)" == "$IMAGE_DIGEST" ]]
fi
