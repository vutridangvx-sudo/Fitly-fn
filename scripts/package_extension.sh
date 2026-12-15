#!/bin/bash
##
# File: scripts/package_extension.sh
# Purpose: Build a clean .zip for Chrome Web Store submission
# Layer: Build
# Domain: DevOps
# Deps: zip CLI, npm run build (lib/supabase.min.js)
##

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
OUTPUT="$ROOT_DIR/fitly-extension.zip"

# Allowlist: only what the extension loads at runtime ships to the store.
# Anything new the extension needs must be added here explicitly.
RUNTIME_PATHS=(
  manifest.json
  service_worker.js
  _locales
  assets
  background
  content_scripts
  extension
  fonts
  icons
  lib
  popup
  sidebar
)

echo "📦 Packaging Fitly extension for Chrome Web Store..."
echo "   Source: $ROOT_DIR"

cd "$ROOT_DIR"

if [ ! -f lib/supabase.min.js ]; then
  echo "❌ lib/supabase.min.js is missing. Run: npm ci && npm run build" >&2
  exit 1
fi

rm -f "$OUTPUT"

zip -r "$OUTPUT" "${RUNTIME_PATHS[@]}" \
  -x "*.md" \
  -x "*.test.js" \
  -x "*.map" \
  -x ".DS_Store" \
  -x "**/.DS_Store"

echo ""
echo "✅ Package created: $OUTPUT"
echo "   Size: $(du -h "$OUTPUT" | cut -f1)"
echo ""
echo "⚠️  Pre-submission checklist:"
echo "   1. Inspect contents: unzip -l $OUTPUT"
echo "   2. Load the unpacked zip in chrome://extensions and run a try-on"
