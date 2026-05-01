#!/bin/bash
# File: bump_version.sh
# Purpose: Auto-bump patch version in manifest.json on each commit
# Usage: Called by git pre-commit hook

MANIFEST="$(git rev-parse --show-toplevel)/manifest.json"

if [ ! -f "$MANIFEST" ]; then
  echo "❌ manifest.json not found"
  exit 1
fi

# Extract current version
CURRENT=$(grep -o '"version": "[^"]*"' "$MANIFEST" | head -1 | grep -o '[0-9]\+\.[0-9]\+\.[0-9]\+')

if [ -z "$CURRENT" ]; then
  echo "❌ Cannot parse version from manifest.json"
  exit 1
fi

# Split version parts
MAJOR=$(echo "$CURRENT" | cut -d. -f1)
MINOR=$(echo "$CURRENT" | cut -d. -f2)
PATCH=$(echo "$CURRENT" | cut -d. -f3)

# Bump patch
NEW_PATCH=$((PATCH + 1))
NEW_VERSION="${MAJOR}.${MINOR}.${NEW_PATCH}"

# Update manifest.json
if [[ "$OSTYPE" == "darwin"* ]]; then
  sed -i '' "s/\"version\": \"${CURRENT}\"/\"version\": \"${NEW_VERSION}\"/" "$MANIFEST"
else
  sed -i "s/\"version\": \"${CURRENT}\"/\"version\": \"${NEW_VERSION}\"/" "$MANIFEST"
fi

# Stage the updated manifest
git add "$MANIFEST"

echo "✅ Version bumped: ${CURRENT} → ${NEW_VERSION}"
