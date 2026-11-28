#!/bin/bash
# Runs a command (e.g. the desktop build) with the PUBLIC backend config from
# backend/supabase/.env.local: the project URL and the publishable key.
# The secret key and the access token are never exported to the build.
#
#   backend/with-env.sh pnpm -F @anlg/desktop tauri build --features dev --bundles app
set -euo pipefail
f="$(cd "$(dirname "$0")" && pwd)/supabase/.env.local"
get() { grep -E "^$1=" "$f" | head -1 | cut -d= -f2-; }
url="$(get SUPABASE_URL)"
key="$(get SUPABASE_PUBLISHABLE_KEY)"
if [[ -z "$url" || -z "$key" ]]; then
  echo "Fill in SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY in $f first." >&2
  exit 1
fi
export VITE_SUPABASE_URL="$url"        # desktop sign-in (supabase-js)
export VITE_SUPABASE_ANON_KEY="$key"   # publishable key: safe to ship
export TIMBRE_SUPABASE_URL="$url"      # Rust: AI proxy endpoint
exec "$@"
