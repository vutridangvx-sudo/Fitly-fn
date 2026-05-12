#!/bin/bash
##
# File: scripts/package_extension.sh
# Purpose: Build a clean .zip for Chrome Web Store submission
# Layer: Build
# Domain: DevOps
# Deps: zip CLI
##

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
OUTPUT="$ROOT_DIR/fitly-extension.zip"

echo "📦 Packaging Fitly extension for Chrome Web Store..."
echo "   Source: $ROOT_DIR"

# Remove old build
rm -f "$OUTPUT"

cd "$ROOT_DIR"

zip -r "$OUTPUT" . \
  -x ".env" \
  -x ".env.*" \
  -x ".git/*" \
  -x ".gitignore" \
  -x ".gitattributes" \
  -x ".github/*" \
  -x "node_modules/*" \
  -x "tests/*" \
  -x ".agents/*" \
  -x ".claude/*" \
  -x ".kiro/*" \
  -x ".gemini/*" \
  -x ".planning/*" \
  -x ".playwright-cli/*" \
  -x ".vscode/*" \
  -x "control-server/*" \
  -x "scripts/*" \
  -x "docs/*" \
  -x "plans/*" \
  -x "supabase/*" \
  -x "web/*" \
  -x "references/*" \
  -x "*.test.js" \
  -x "*.config.js" \
  -x "key.pem" \
  -x "package.json" \
  -x "package-lock.json" \
  -x "fitly-extension.zip" \
  -x ".DS_Store" \
  -x "**/.DS_Store"

echo ""
echo "✅ Package created: $OUTPUT"
echo "   Size: $(du -h "$OUTPUT" | cut -f1)"
echo ""
echo "⚠️  Pre-submission checklist:"
echo "   1. Verify .env is NOT included: unzip -l $OUTPUT | grep '.env'"
echo "   2. Verify no test files: unzip -l $OUTPUT | grep '.test.js'"
echo "   3. Verify no secrets: unzip -l $OUTPUT | grep 'key.pem'"
