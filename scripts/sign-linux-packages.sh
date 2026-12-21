#!/usr/bin/env bash
# Writes SHA256SUMS for the Linux packages and, when LINUX_GPG_PRIVATE_KEY is
# set, adds detached armored signatures (.asc) and checks them. Without the
# key the packages stay unsigned and the step says so.
#
# Environment:
#   LINUX_GPG_PRIVATE_KEY  base64 of an armored, passphrase-less GPG private key
#
# Usage: scripts/sign-linux-packages.sh [BIN_DIR]
set -euo pipefail

bin="${1:-bin}"

shopt -s nullglob
files=(
  "$bin"/netstar-launcher_*.deb
  "$bin"/netstar-launcher-*.rpm
)
if [ "${#files[@]}" -eq 0 ]; then
  echo "FAIL: no Linux packages were found in $bin" >&2
  exit 1
fi

names=()
for file in "${files[@]}"; do
  names+=("$(basename "$file")")
done
(
  cd "$bin"
  sha256sum "${names[@]}" > SHA256SUMS
)
echo "Wrote $bin/SHA256SUMS"

if [ -z "${LINUX_GPG_PRIVATE_KEY:-}" ]; then
  echo 'Linux package signing key is not set; leaving the packages unsigned.'
  exit 0
fi
if ! command -v gpg >/dev/null 2>&1; then
  echo 'FAIL: gpg is not installed, so the Linux packages cannot be signed.' >&2
  exit 1
fi

work="$(mktemp -d)"
export GNUPGHOME="$work/gpg"
mkdir -p "$GNUPGHOME"
chmod 700 "$GNUPGHOME"
trap 'rm -rf "$work"' EXIT

printf '%s' "$LINUX_GPG_PRIVATE_KEY" | base64 --decode | gpg --batch --import -
for file in "${files[@]}" "$bin/SHA256SUMS"; do
  gpg --batch --yes --armor --detach-sign --output "$file.asc" "$file"
done
for file in "${files[@]}" "$bin/SHA256SUMS"; do
  gpg --batch --verify "$file.asc" "$file"
done
echo 'Signed the Linux packages and SHA256SUMS with GPG.'
