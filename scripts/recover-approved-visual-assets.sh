#!/usr/bin/env bash
set -euo pipefail
# Explicit operator invocation only; no automatic paid runner or deployment.
out="${1:-.ifund-asset-staging}"
mkdir -p "$out"
for id in heic1007c heic2007a heic1007f; do
  tmp=$(mktemp "$out/.download.XXXXXX")
  trap 'rm -f "$tmp"' EXIT
  curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --max-time 90 --max-filesize 15000000 "https://cdn.esahubble.org/archives/images/large/$id.jpg" -o "$tmp"
  test "$(od -An -tx1 -N3 "$tmp" | tr -d ' \n')" = ffd8ff
  mv "$tmp" "$out/$id.jpg"
  trap - EXIT
done
(cd "$out"; sha256sum heic1007c.jpg heic2007a.jpg heic1007f.jpg > SHA256SUMS)
echo "Staged only. Verify exact visual, full source credit, optimization and production path before publishing."
