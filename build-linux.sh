#!/usr/bin/env bash
# Build the AppImage and Debian installer on Linux.
set -e
cd "$(dirname "${BASH_SOURCE[0]}")"
if ! command -v node >/dev/null 2>&1; then
  printf '%s\n' 'Install Node.js 24 or newer, then run this builder again.' >&2
  exit 1
fi
# The builder is TypeScript that Node 24 or newer runs directly; older versions cannot start it.
node_major="$(node -p 'parseInt(process.versions.node)')"
if [ "$node_major" -lt 24 ]; then
  printf '%s\n' "Livery needs Node.js 24 or newer; this computer has Node.js $node_major. Install Node.js 24, then run this builder again." >&2
  exit 1
fi
exec node scripts/build-desktop.cts linux "$@"
